import { describe, expect, it } from "vitest";

import type { AiRequest, ReviseProgressSnapshot } from "../../shared/ai";
import { parseRevision } from "../../shared/ai-prompt";
import { mergeRanges, planTwoPassChunks, splitSections } from "../../shared/revise-parts";
import { latestThinkingSnippet, runTwoPassRevise, type ModelInvoker } from "./revise-runner";

const para = (tag: string, len = 420) => `${tag} ${"정말 글쓰기는 좋은 습관입니다. ".repeat(Math.ceil(len / 18)).slice(0, len)}`;
const DOC = `## 첫째\n\n${para("도입", 450)}\n\n## 둘째\n\n${para("전개", 450)}\n\n## 셋째\n\n${para("마무리", 450)}\n`;

const baseRequest: AiRequest = {
  runId: "run-1",
  task: "revise",
  rules: "- 존댓말",
  reviseRules: "- 군더더기 빼기",
  noteName: "긴 글",
  text: DOC,
  before: "",
  instruction: "",
  templatePrompt: "",
  web: false,
  groundedOnly: false,
  references: [],
};

describe("latestThinkingSnippet", () => {
  it("사고 스트림에서 마지막 의미 있는 한 줄을 정리해 뽑는다", () => {
    expect(latestThinkingSnippet("- 첫 줄 확인\n- 둘째 절의 숫자 표기를 비교하는 중\n  ")).toBe("둘째 절의 숫자 표기를 비교하는 중");
    expect(latestThinkingSnippet("가".repeat(120), 20)).toBe(`${"가".repeat(19)}…`);
  });
});

describe("runTwoPassRevise", () => {
  it("Pass 1 브리프 → Pass 2 섹션별 교정(진행 스냅샷 포함) → 원문 합치기까지 수행한다", async () => {
    const chunks = planTwoPassChunks(DOC)!;
    expect(chunks).toHaveLength(3);

    const snapshots: ReviseProgressSnapshot[] = [];
    const prompts: string[] = [];

    const invoke: ModelInvoker = async ({ prompt, onDelta, onThinkingDelta }) => {
      prompts.push(prompt);
      if (prompt.includes("고친 글 전체는 쓰지 마세요")) {
        onThinkingDelta?.("전체 논지와 용어 일관성을 확인하는 중");
        const out = "<brief>\n- 핵심 논지: 매일 쓰기\n- 용어 통일: 습관\n</brief>\n<suggestions>\n- 셋째 절 제목을 구체화하기 / 추상적임\n</suggestions>";
        onDelta(out.slice(0, 20));
        onDelta(out.slice(20));
        return out;
      }
      const sectionText = prompt.match(/<text>\n([\s\S]*?)\n<\/text>/)?.[1] ?? "";
      const revised = sectionText.replace(/정말 /g, "");
      const heading = sectionText.split("\n")[0] ?? "";
      const out = `<revised>\n${revised}\n</revised>\n<notes>\n- 정말 글쓰기는 → 글쓰기는 / ${heading} 군더더기 제거\n</notes>`;
      onDelta(out.slice(0, 30));
      onDelta(out.slice(30));
      return out;
    };

    const result = await runTwoPassRevise({
      request: baseRequest,
      markdown: DOC,
      chunks,
      signal: new AbortController().signal,
      invoke,
      onProgress: (snap) => snapshots.push(snap),
      concurrency: 2,
      throttleMs: 0,
    });

    // Pass 1 (1회) + Pass 2 (3섹션) = 4회 호출
    expect(prompts).toHaveLength(4);
    expect(prompts.slice(1).every((p) => p.includes("<outline>") && p.includes("핵심 논지: 매일 쓰기"))).toBe(true);

    // 진행 상태 전환 검증: brief(thinking 포함) → sections(analyzing/writing/done) → finalize
    expect(snapshots[0]!.phase).toBe("brief");
    expect(snapshots.some((s) => s.phase === "brief" && s.thinkingSummary.includes("용어 일관성"))).toBe(true);
    expect(snapshots.some((s) => s.phase === "sections" && s.sections.some((sec) => sec.status === "analyzing"))).toBe(true);
    expect(snapshots.some((s) => s.phase === "sections" && s.sections.some((sec) => sec.status === "writing" && sec.percent > 0))).toBe(true);
    const last = snapshots[snapshots.length - 1]!;
    expect(last.phase).toBe("finalize");
    expect(last.sections.every((sec) => sec.status === "done" && sec.percent === 100)).toBe(true);
    expect(last.sections.every((sec) => sec.workerId === 0 || sec.workerId === 1)).toBe(true);
    expect(new Set(last.sections.map((sec) => sec.workerId))).toEqual(new Set([0, 1]));
    expect(last.sections.map((sec) => [sec.startLine, sec.endLine])).toEqual([
      [1, 3],
      [5, 7],
      [9, 11],
    ]);

    const parsed = parseRevision(result);
    expect(parsed.revised).toBe(DOC.replace(/정말 /g, "").trimEnd());
    expect(parsed.notes).toHaveLength(3);
    expect(parsed.suggestions).toEqual(["셋째 절 제목을 구체화하기 / 추상적임"]);
  });

  it("부분 퇴고에서는 선택하지 않은 가운데 섹션을 원문 그대로 보존한다", async () => {
    const sections = splitSections(DOC);
    const picked = mergeRanges(DOC, [sections[0]!, sections[2]!]);
    const chunks = planTwoPassChunks(DOC, picked)!;
    expect(chunks.map((c) => c.title)).toEqual(["첫째", "셋째"]);

    const invoke: ModelInvoker = async ({ prompt }) => {
      if (prompt.includes("고친 글 전체는 쓰지 마세요")) return "<brief>\n요약\n</brief>";
      const sectionText = prompt.match(/<text>\n([\s\S]*?)\n<\/text>/)?.[1] ?? "";
      return `<revised>\n${sectionText.replace(/정말 /g, "")}\n</revised>`;
    };

    const result = await runTwoPassRevise({
      request: baseRequest,
      markdown: DOC,
      chunks,
      signal: new AbortController().signal,
      invoke,
      onProgress: () => {},
      throttleMs: 0,
    });

    const parsed = parseRevision(result);
    const outSections = splitSections(parsed.revised);
    expect(parsed.revised.slice(outSections[0]!.start, outSections[0]!.end)).not.toContain("정말 ");
    expect(parsed.revised.slice(outSections[1]!.start, outSections[1]!.end)).toContain("정말 ");
    expect(parsed.revised.slice(outSections[2]!.start, outSections[2]!.end)).not.toContain("정말 ");
  });

  it("Pass 2 도중 취소(abort)되면 실행 중인 모든 섹션 호출에 abort 신호를 전달하고 중단한다", async () => {
    const chunks = planTwoPassChunks(DOC)!;
    const controller = new AbortController();
    let abortedSignals = 0;
    let pass2Started = 0;

    const invoke: ModelInvoker = ({ prompt, signal }) => {
      if (prompt.includes("고친 글 전체는 쓰지 마세요")) return Promise.resolve("<brief>\n브리프\n</brief>");
      pass2Started++;
      return new Promise<string>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          abortedSignals++;
          reject(new Error("취소했어요."));
        });
        if (pass2Started === 2) {
          setTimeout(() => controller.abort(), 20);
        }
      });
    };

    await expect(
      runTwoPassRevise({
        request: baseRequest,
        markdown: DOC,
        chunks,
        signal: controller.signal,
        invoke,
        onProgress: () => {},
        concurrency: 2,
        throttleMs: 0,
      }),
    ).rejects.toThrow("취소");

    expect(pass2Started).toBe(2);
    expect(abortedSignals).toBe(2);
  });

  it("섹션 응답이 비어 있으면 해당 구간을 지우지 않고 원문을 보존한다", async () => {
    const chunks = planTwoPassChunks(DOC)!;
    const invoke: ModelInvoker = async ({ prompt }) => {
      if (prompt.includes("고친 글 전체는 쓰지 마세요")) return "<brief>\n브리프\n</brief>";
      if (prompt.includes("1/3번째 구간")) return "<revised>\n\n</revised>";
      const sectionText = prompt.match(/<text>\n([\s\S]*?)\n<\/text>/)?.[1] ?? "";
      return `<revised>\n${sectionText.replace(/정말 /g, "")}\n</revised>`;
    };

    const result = await runTwoPassRevise({
      request: baseRequest,
      markdown: DOC,
      chunks,
      signal: new AbortController().signal,
      invoke,
      onProgress: () => {},
      throttleMs: 0,
    });

    const parsed = parseRevision(result);
    expect(parsed.revised).toContain(chunks[0]!.text);
  });
});
