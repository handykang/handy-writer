import type { AiRequest, ReviseProgressSnapshot, ReviseSectionProgress, ReviseTwoPassPhase } from "../../shared/ai";
import { buildReviseBriefPrompt, buildReviseSectionPrompt, formatRevisionResult, parseReviseBrief, parseRevision } from "../../shared/ai-prompt";
import { buildOutlineSummary, reviseProgress, spliceParts, type ReviseChunk } from "../../shared/revise-parts";

/** 모델 호출 추상화 (Claude CLI / Anthropic API / OpenAI 호환 API 공통) */
export type ModelInvoker = (options: {
  prompt: string;
  signal: AbortSignal;
  long?: boolean;
  onDelta: (text: string) => void;
  onThinkingDelta?: (text: string) => void;
}) => Promise<string>;

export interface TwoPassReviseOptions {
  request: AiRequest;
  markdown: string;
  chunks: ReviseChunk[];
  signal: AbortSignal;
  invoke: ModelInvoker;
  onProgress: (snapshot: ReviseProgressSnapshot) => void;
  /** 동시에 실행할 최대 섹션 수 (기본 2) */
  concurrency?: number;
  /** 스트리밍 중 진행 이벤트 최소 간격(ms). 테스트에서는 0으로 줄일 수 있다. */
  throttleMs?: number;
}

const DEFAULT_CONCURRENCY = 2;
const DEFAULT_THROTTLE_MS = 90;
const MAX_COMBINED_NOTES = 50;

/** thinking_delta 누적 텍스트에서 화면에 보여 줄 최근 한 줄 요약을 뽑는다. */
export function latestThinkingSnippet(accumulated: string, maxChars = 90): string {
  const lines = accumulated
    .split("\n")
    .map((line) => line.replace(/^\s*[-*•#>0-9.)]+\s*/, "").replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 2);
  const last = lines[lines.length - 1] ?? "";
  if (last.length <= maxChars) return last;
  return `${last.slice(0, maxChars - 1)}…`;
}

function dedupeLines(groups: string[][], limit?: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of groups) {
    for (const item of group) {
      const key = item.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
      if (limit !== undefined && out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * 2패스 하이브리드 퇴고를 실행한다:
 * 1) Pass 1: 글 전체를 빠르게 훑어 전체 맥락 브리프와 구조 제안 추출
 * 2) Pass 2: [전체 목차 + 브리프 + 현재 섹션]으로 섹션별 교정 (제한된 동시성)
 * 3) Finalize: 고친 섹션들을 원문에 끼워 넣고 고친 점·제안을 합친다.
 */
export async function runTwoPassRevise({
  request,
  markdown,
  chunks,
  signal,
  invoke,
  onProgress,
  concurrency = DEFAULT_CONCURRENCY,
  throttleMs = DEFAULT_THROTTLE_MS,
}: TwoPassReviseOptions): Promise<string> {
  if (signal.aborted) throw new Error("취소했어요.");

  let phase: ReviseTwoPassPhase = "brief";
  let brief = "";
  let thinkingSummary = "";
  let livePreview = "";
  let liveSectionIndex: number | null = null;
  let pass1Suggestions: string[] = [];

  const sections: ReviseSectionProgress[] = chunks.map((chunk) => ({
    index: chunk.index,
    title: chunk.title,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    chars: chunk.text.length,
    status: "pending",
    percent: 0,
    notesCount: 0,
  }));

  const sectionSuggestionCounts = new Array<number>(chunks.length).fill(0);

  const snapshot = (): ReviseProgressSnapshot => ({
    mode: "two-pass",
    phase,
    brief,
    thinkingSummary,
    sections: sections.map((s) => ({ ...s })),
    totalNotes: sections.reduce((sum, s) => sum + s.notesCount, 0),
    totalSuggestions: pass1Suggestions.length + sectionSuggestionCounts.reduce((sum, n) => sum + n, 0),
    livePreview,
    liveSectionIndex,
  });

  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  const emitNow = () => {
    if (throttleTimer) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    dirty = false;
    onProgress(snapshot());
  };
  const emitSoon = () => {
    if (throttleMs <= 0) {
      emitNow();
      return;
    }
    dirty = true;
    if (throttleTimer) return;
    throttleTimer = setTimeout(() => {
      throttleTimer = null;
      if (dirty) emitNow();
    }, throttleMs);
  };

  try {
    emitNow();

    // Pass 1: 전체 맥락 브리프
    let briefRaw = "";
    let pass1Thinking = "";
    const briefPrompt = buildReviseBriefPrompt(request, markdown);
    const pass1Output = await invoke({
      prompt: briefPrompt,
      signal,
      long: false,
      onDelta: (delta) => {
        briefRaw += delta;
        const parsed = parseReviseBrief(briefRaw, { streaming: true });
        if (parsed.brief) brief = parsed.brief;
        if (parsed.suggestions.length) pass1Suggestions = parsed.suggestions;
        emitSoon();
      },
      onThinkingDelta: (delta) => {
        pass1Thinking += delta;
        const snippet = latestThinkingSnippet(pass1Thinking);
        if (snippet && snippet !== thinkingSummary) {
          thinkingSummary = snippet;
          emitSoon();
        }
      },
    });

    if (signal.aborted) throw new Error("취소했어요.");

    const finalPass1 = parseReviseBrief(pass1Output);
    brief = finalPass1.brief;
    pass1Suggestions = finalPass1.suggestions;
    thinkingSummary = "";
    phase = "sections";
    emitNow();

    // Pass 2: 섹션별 교정 (제한된 동시성)
    const local = new AbortController();
    const onParentAbort = () => local.abort();
    signal.addEventListener("abort", onParentAbort);

    const revisedTexts = new Array<string>(chunks.length);
    const chunkNotes: string[][] = Array.from({ length: chunks.length }, () => []);
    const chunkSuggestions: string[][] = Array.from({ length: chunks.length }, () => []);

    let cursor = 0;
    const workerCount = Math.max(1, Math.min(concurrency, chunks.length));

    const runWorker = async (workerId: number) => {
      while (cursor < chunks.length && !local.signal.aborted) {
        const i = cursor++;
        const chunk = chunks[i]!;
        sections[i]!.workerId = workerId;
        sections[i]!.status = "analyzing";
        emitNow();

        const outline = buildOutlineSummary(markdown, chunks, i);
        const prompt = buildReviseSectionPrompt(request, outline, brief, chunk, chunks.length);
        let secRaw = "";
        let secThinking = "";

        try {
          const output = await invoke({
            prompt,
            signal: local.signal,
            long: true,
            onDelta: (delta) => {
              secRaw += delta;
              const p = reviseProgress(secRaw, chunk.text.length);
              const partial = parseRevision(secRaw, { streaming: true });
              if (p.stage === "writing" || p.stage === "notes" || p.stage === "suggestions") {
                sections[i]!.status = "writing";
                sections[i]!.percent = p.stage === "writing" ? p.percent : 99;
                sections[i]!.notesCount = p.notes;
                sectionSuggestionCounts[i] = partial.suggestions.length;
                liveSectionIndex = i;
                livePreview = partial.revised;
                emitSoon();
              }
            },
            onThinkingDelta: (delta) => {
              secThinking += delta;
              const snippet = latestThinkingSnippet(secThinking);
              if (snippet && snippet !== thinkingSummary) {
                thinkingSummary = snippet;
                emitSoon();
              }
            },
          });

          if (local.signal.aborted) return;

          const parsed = parseRevision(output);
          revisedTexts[i] = parsed.revised.trim() ? parsed.revised : chunk.text;
          chunkNotes[i] = parsed.notes;
          chunkSuggestions[i] = parsed.suggestions;
          sections[i]!.status = "done";
          sections[i]!.percent = 100;
          sections[i]!.notesCount = parsed.notes.length;
          sectionSuggestionCounts[i] = parsed.suggestions.length;
          if (liveSectionIndex === i) livePreview = revisedTexts[i]!;
          emitNow();
        } catch (error) {
          if (!local.signal.aborted) {
            sections[i]!.status = "error";
            emitNow();
            local.abort();
          }
          throw error;
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: workerCount }, (_, workerId) => runWorker(workerId)));
    } finally {
      signal.removeEventListener("abort", onParentAbort);
    }

    if (signal.aborted) throw new Error("취소했어요.");

    // Finalize: 원문 자리에 끼워 넣고 고친 점·제안을 합친다.
    phase = "finalize";
    thinkingSummary = "";
    liveSectionIndex = null;
    emitNow();

    const finalRevised = spliceParts(markdown, chunks, revisedTexts);
    const allNotes = dedupeLines(chunkNotes, MAX_COMBINED_NOTES);
    const allSuggestions = dedupeLines([pass1Suggestions, ...chunkSuggestions]);
    return formatRevisionResult(finalRevised, allNotes, allSuggestions);
  } finally {
    if (throttleTimer) clearTimeout(throttleTimer);
  }
}
