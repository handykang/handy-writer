/** 퇴고할 부분을 고르고, 고른 부분만 보낸 뒤 결과를 원문 자리에 다시 끼워 넣는다. */

export interface TextSection {
  /** 제목 (제목 앞 글이면 빈 문자열) */
  title: string;
  /** 제목 수준 (제목 앞 글은 0) */
  level: number;
  /** 원문에서의 범위 [start, end). 끝의 빈 줄은 빼서 원문 자리에 그대로 남는다. */
  start: number;
  end: number;
  /** 제목 줄을 뺀 본문의 첫 줄 (미리보기) */
  preview: string;
}

export interface TextRange {
  start: number;
  end: number;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;

/** 마크다운을 제목마다 나눈다. 코드 블록 안의 `#`은 제목으로 보지 않는다. 제목 앞의 글은 첫 칸이 된다. */
export function splitSections(markdown: string): TextSection[] {
  const heads: { start: number; level: number; title: string }[] = [];
  let fenced = false;
  let offset = 0;
  for (const line of markdown.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced) {
      const match = HEADING.exec(line);
      if (match) heads.push({ start: offset, level: match[1]!.length, title: match[2]!.replace(/\s+#+\s*$/, "").trim() });
    }
    offset += line.length + 1;
  }
  const starts = [{ start: 0, level: 0, title: "" }, ...heads];
  const sections: TextSection[] = [];
  starts.forEach((head, i) => {
    const next = i + 1 < starts.length ? starts[i + 1]!.start : markdown.length;
    let start = head.start;
    const raw = markdown.slice(start, next);
    if (head.level === 0) {
      // 제목 앞 글: 앞의 빈 줄을 건너뛴다. 비었으면 칸을 만들지 않는다.
      if (!raw.trim()) return;
      start += raw.length - raw.trimStart().length;
    }
    const end = start + markdown.slice(start, next).trimEnd().length;
    const body = markdown.slice(start, end).split("\n").slice(head.level === 0 ? 0 : 1);
    const preview = body.map((l) => l.trim()).find(Boolean) ?? "";
    sections.push({ title: head.title, level: head.level, start, end, preview: preview.slice(0, 120) });
  });
  return sections;
}

/** 고른 칸들을 범위로 모은다. 사이에 빈 줄만 있는 이웃 칸은 한 범위로 합친다. */
export function mergeRanges(markdown: string, sections: TextRange[]): TextRange[] {
  const sorted = [...sections].sort((a, b) => a.start - b.start);
  const ranges: TextRange[] = [];
  for (const s of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && !markdown.slice(last.end, s.start).trim()) last.end = Math.max(last.end, s.end);
    else ranges.push({ start: s.start, end: s.end });
  }
  return ranges;
}

/** 고른 범위들을 `<part n="1">…</part>`로 감싸 AI에 보낼 글을 만든다. */
export function partsText(markdown: string, ranges: TextRange[]): string {
  return ranges.map((r, i) => `<part n="${i + 1}">\n${markdown.slice(r.start, r.end)}\n</part>`).join("\n\n");
}

/** 고친 글에서 part들을 꺼낸다. 수가 맞지 않으면 null (part가 하나면 태그 없는 답도 받아 준다). */
export function parseParts(revised: string, count: number): string[] | null {
  const parts: string[] = [];
  const re = /<part n="(\d+)">\n?([\s\S]*?)\n?<\/part>/g;
  for (let m = re.exec(revised); m; m = re.exec(revised)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= count) parts[n - 1] = m[2]!.replace(/\s+$/, "");
  }
  if (parts.length === 0 && count === 1 && revised.trim() && !/<part\b/.test(revised)) return [revised.replace(/\s+$/, "")];
  if (parts.length !== count || parts.some((p) => p === undefined)) return null;
  return parts;
}

/** 받는 중인 고친 글에서 part 태그를 걷어 읽기 좋게 만든다. */
export function stripPartTags(revised: string): string {
  return revised.replace(/<\/?part(?:\s+n="\d+")?>\n?/g, "").replace(/<\/?p?a?r?t?(?:\s[^>]*)?$/, "");
}

/** 고친 part들을 원문 자리에 끼워 넣어 글 전체를 만든다. */
export function spliceParts(markdown: string, ranges: TextRange[], parts: string[]): string {
  let out = "";
  let at = 0;
  ranges.forEach((r, i) => {
    out += markdown.slice(at, r.start) + (parts[i] ?? markdown.slice(r.start, r.end));
    at = r.end;
  });
  return out + markdown.slice(at);
}

export type ReviseStage = "reading" | "writing" | "notes" | "suggestions";

export interface ReviseChunk {
  index: number;
  title: string;
  start: number;
  end: number;
  /** 원문 기준 1-based 시작/끝 줄 번호 (양 끝 포함) */
  startLine: number;
  endLine: number;
  text: string;
}

export interface TwoPassOptions {
  /** 이 글자 수 미만이면 단일 호출 유지 */
  minTotalChars?: number;
  /** 이 글자 수보다 짧은 이웃 섹션은 가능한 경우 하나로 묶음 */
  minChunkChars?: number;
  /** 한 섹션이 이 길이를 넘으면 문단 경계로 쪼갬 */
  maxChunkChars?: number;
}

export const TWO_PASS_DEFAULTS = {
  minTotalChars: 800,
  minChunkChars: 350,
  maxChunkChars: 3500,
} as const;

/** 원문 문자 오프셋을 1-based 줄 번호로 바꾼다. */
export function offsetToLine(markdown: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, markdown.length));
  let line = 1;
  for (let i = 0; i < clamped; i++) {
    if (markdown.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** 범위 [start, end)의 1-based 시작·끝 줄 번호 (양 끝 포함) */
export function rangeLineBounds(markdown: string, start: number, end: number): { startLine: number; endLine: number } {
  const startLine = offsetToLine(markdown, start);
  let last = Math.max(start, end - 1);
  while (last > start && markdown.charCodeAt(last) === 10) last--;
  const endLine = offsetToLine(markdown, last);
  return { startLine, endLine: Math.max(startLine, endLine) };
}

function combineTitles(titles: string[]): string {
  const unique = titles.map((t) => t.trim()).filter(Boolean);
  if (unique.length === 0) return "";
  if (unique.length === 1) return unique[0]!;
  if (unique.length === 2) return `${unique[0]} · ${unique[1]}`;
  return `${unique[0]} · ${unique[1]} (+${unique.length - 2})`;
}

interface RawChunk {
  titles: string[];
  start: number;
  end: number;
}

/** 아주 긴 섹션 하나를 문단 경계(`\n\n`)에서 여러 조각으로 나눈다. */
function splitOversized(markdown: string, raw: RawChunk, maxChars: number): RawChunk[] {
  if (raw.end - raw.start <= maxChars) return [raw];
  const slice = markdown.slice(raw.start, raw.end);
  const breaks: number[] = [];
  const re = /\n{2,}/g;
  for (let m = re.exec(slice); m; m = re.exec(slice)) breaks.push(m.index);
  if (breaks.length === 0) return [raw];

  const out: RawChunk[] = [];
  let cursor = raw.start;
  let lastBreakEnd = -1;
  const baseTitle = combineTitles(raw.titles);
  for (const rel of breaks) {
    const absEnd = raw.start + rel;
    const sepMatch = /^\n+/.exec(slice.slice(rel));
    const sepLen = sepMatch ? sepMatch[0].length : 2;
    if (absEnd - cursor > maxChars && lastBreakEnd > cursor) {
      out.push({ titles: baseTitle ? [baseTitle] : [], start: cursor, end: lastBreakEnd });
      cursor = lastBreakEnd;
      while (cursor < raw.end && (markdown[cursor] === "\n" || markdown[cursor] === "\r")) cursor++;
    }
    lastBreakEnd = absEnd;
    if (absEnd - cursor >= maxChars) {
      out.push({ titles: baseTitle ? [baseTitle] : [], start: cursor, end: absEnd });
      cursor = absEnd + sepLen;
      lastBreakEnd = -1;
    }
  }
  if (cursor < raw.end) {
    const trimmed = markdown.slice(cursor, raw.end).trimEnd();
    if (trimmed) out.push({ titles: baseTitle ? [baseTitle] : [], start: cursor, end: cursor + trimmed.length });
  }
  return out.length > 0 ? out : [raw];
}

/**
 * 2패스 하이브리드 퇴고용 섹션 청크를 계획한다.
 * 짧은 글이거나 섹션이 1개뿐이면 null을 돌려주어 기존 단일 호출을 유지한다.
 */
export function planTwoPassChunks(markdown: string, ranges?: TextRange[] | null, options: TwoPassOptions = {}): ReviseChunk[] | null {
  const minTotalChars = options.minTotalChars ?? TWO_PASS_DEFAULTS.minTotalChars;
  const minChunkChars = options.minChunkChars ?? TWO_PASS_DEFAULTS.minChunkChars;
  const maxChunkChars = options.maxChunkChars ?? TWO_PASS_DEFAULTS.maxChunkChars;

  const baseSections: RawChunk[] = [];
  if (ranges && ranges.length > 0) {
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    for (const range of sorted) {
      const slice = markdown.slice(range.start, range.end);
      const sub = splitSections(slice);
      for (const s of sub) {
        baseSections.push({ titles: s.title ? [s.title] : [], start: range.start + s.start, end: range.start + s.end });
      }
    }
  } else {
    for (const s of splitSections(markdown)) {
      baseSections.push({ titles: s.title ? [s.title] : [], start: s.start, end: s.end });
    }
  }

  const totalChars = baseSections.reduce((sum, s) => sum + (s.end - s.start), 0);
  if (baseSections.length < 2 || totalChars < minTotalChars) return null;

  const expanded = baseSections.flatMap((s) => splitOversized(markdown, s, maxChunkChars));
  const contiguous = (a: RawChunk, b: RawChunk) => !markdown.slice(a.end, b.start).trim();
  const canMerge = (a: RawChunk, b: RawChunk) => contiguous(a, b) && b.end - a.start <= maxChunkChars;

  const merged: RawChunk[] = [];
  for (let i = 0; i < expanded.length; i++) {
    const cur = expanded[i]!;
    const prev = merged[merged.length - 1];
    const remainingAfter = expanded.length - 1 - i;
    const prevLen = prev ? prev.end - prev.start : 0;
    const curLen = cur.end - cur.start;
    const wouldKeepMulti = merged.length + remainingAfter >= 2;
    if (prev && wouldKeepMulti && canMerge(prev, cur) && (prevLen < minChunkChars || curLen < minChunkChars)) {
      prev.end = cur.end;
      prev.titles.push(...cur.titles);
    } else {
      merged.push({ titles: [...cur.titles], start: cur.start, end: cur.end });
    }
  }

  if (merged.length < 2) return null;

  return merged.map((item, index) => {
    const { startLine, endLine } = rangeLineBounds(markdown, item.start, item.end);
    return {
      index,
      title: combineTitles(item.titles),
      start: item.start,
      end: item.end,
      startLine,
      endLine,
      text: markdown.slice(item.start, item.end),
    };
  });
}

/** Pass 2 호출에 넘길 전체 목차 요약(줄 범위 포함). activeIndex를 주면 현재 구간을 표시한다. */
export function buildOutlineSummary(markdown: string, chunks: ReviseChunk[], activeIndex?: number): string {
  const sections = splitSections(markdown);
  const active = activeIndex !== undefined ? chunks[activeIndex] : undefined;
  return sections
    .map((s) => {
      const { startLine, endLine } = rangeLineBounds(markdown, s.start, s.end);
      const prefix = s.level > 0 ? `${"#".repeat(s.level)} ${s.title}` : "(제목 앞 글)";
      const mark = active && s.start < active.end && s.end > active.start ? "  ← 현재 퇴고 구간" : "";
      return `- ${prefix} (L${startLine}–L${endLine})${mark}`;
    })
    .join("\n");
}

/**
 * 받는 중인 퇴고 답에서 어디까지 왔는지 본다.
 * 고친 글을 쓰는 동안은 원문 길이에 견준 비율(%)을, 고친 점을 쓰는 동안은 지금까지 쓴 줄 수를 알려 준다.
 */
export function reviseProgress(raw: string, sourceLength: number): { stage: ReviseStage; percent: number; notes: number } {
  const count = (tag: string) => {
    const open = raw.indexOf(`<${tag}>`);
    if (open === -1) return 0;
    const close = raw.indexOf(`</${tag}>`, open);
    return raw.slice(open, close === -1 ? undefined : close).split("\n").filter((l) => /^\s*[-*•]\s+\S/.test(l)).length;
  };
  if (raw.includes("<suggestions>")) return { stage: "suggestions", percent: 100, notes: count("notes") };
  if (raw.includes("<notes>")) return { stage: "notes", percent: 100, notes: count("notes") };
  const open = raw.indexOf("<revised>");
  if (open === -1) return { stage: "reading", percent: 0, notes: 0 };
  const close = raw.indexOf("</revised>", open);
  if (close !== -1) return { stage: "notes", percent: 100, notes: 0 };
  const written = stripPartTags(raw.slice(open + "<revised>".length)).trim().length;
  return { stage: "writing", percent: Math.min(99, Math.round((written / Math.max(1, sourceLength)) * 100)), notes: 0 };
}
