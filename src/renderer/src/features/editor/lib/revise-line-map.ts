import type { ReviseSectionStatus } from "@shared/ai";
import { rangeLineBounds, type ReviseStage } from "@shared/revise-parts";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import type { EditorContext } from "@/entities/note/model/use-editor-bridge";

/** 퇴고 마크다운의 줄 범위와 대응하는 ProseMirror 최상위 블록 하나 */
export interface BlockLineEntry {
  blockIndex: number;
  pos: number;
  endPos: number;
  /** context.text 기준 1-based 시작/끝 줄 번호 (양 끝 포함) */
  startLine: number;
  endLine: number;
  isHeading: boolean;
  headingText: string;
}

export interface ReviseLineMap {
  entries: BlockLineEntry[];
  totalLines: number;
  hasSelection: boolean;
  selectionFrom: number;
  selectionTo: number;
}

export interface VisibleBlockTarget {
  entry: BlockLineEntry;
  element: HTMLElement | null;
  rect: DOMRect;
}

interface MarkdownLike {
  parse: (markdown: string) => JSONContent;
  serialize: (doc: JSONContent) => string;
  instance?: {
    Lexer: new (options: unknown) => { lex: (src: string) => Array<{ type: string; raw: string }> };
    defaults: unknown;
  };
}

interface TopBlock {
  blockIndex: number;
  pos: number;
  endPos: number;
  node: ProseMirrorNode;
}

function collectTopBlocks(doc: ProseMirrorNode, from: number, to: number, hasSelection: boolean): TopBlock[] {
  const blocks: TopBlock[] = [];
  let blockIndex = 0;
  doc.forEach((node, pos) => {
    const endPos = pos + node.nodeSize;
    if (!hasSelection || (pos < to && endPos > from)) {
      blocks.push({ blockIndex, pos, endPos, node });
    }
    blockIndex++;
  });
  return blocks;
}

function lineCountOf(text: string): number {
  if (!text) return 1;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lines++;
  }
  return lines;
}

function toEntry(block: TopBlock, startLine: number, endLine: number): BlockLineEntry {
  const isHeading = block.node.type.name === "heading";
  return {
    blockIndex: block.blockIndex,
    pos: block.pos,
    endPos: block.endPos,
    startLine,
    endLine: Math.max(startLine, endLine),
    isHeading,
    headingText: isHeading ? block.node.textContent.trim() : "",
  };
}

/**
 * source-keeper.ts와 같은 방식으로 `@tiptap/markdown` Lexer가 나눈 최상위 토큰과
 * ProseMirror 최상위 블록을 1:1로 맞춰 정확한 줄 번호 범위를 계산한다.
 */
function buildByLexer(markdown: MarkdownLike, source: string, blocks: readonly TopBlock[]): BlockLineEntry[] | null {
  if (!markdown.instance?.Lexer || blocks.length === 0) return null;
  let tokens: Array<{ type: string; raw: string }>;
  try {
    tokens = new markdown.instance.Lexer(markdown.instance.defaults).lex(source);
  } catch {
    return null;
  }
  if (tokens.map((t) => t.raw).join("") !== source) return null;

  const ranges: Array<{ startLine: number; endLine: number; nodeCount: number }> = [];
  let offset = 0;
  let totalNodes = 0;
  for (const token of tokens) {
    const start = offset;
    offset += token.raw.length;
    if (token.type === "space") continue;
    const raw = token.raw.replace(/\n+$/, "");
    if (!raw) continue;
    let nodeCount = 1;
    try {
      nodeCount = (markdown.parse(raw).content ?? []).length;
    } catch {
      return null;
    }
    if (nodeCount === 0) continue;
    const bounds = rangeLineBounds(source, start, start + raw.length);
    ranges.push({ ...bounds, nodeCount });
    totalNodes += nodeCount;
  }

  if (totalNodes !== blocks.length) return null;

  const entries: BlockLineEntry[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.nodeCount === 1) {
      entries.push(toEntry(blocks[cursor++]!, range.startLine, range.endLine));
      continue;
    }
    const span = Math.max(1, range.endLine - range.startLine + 1);
    for (let k = 0; k < range.nodeCount; k++) {
      const startLine = range.startLine + Math.floor((k * span) / range.nodeCount);
      const endLine =
        k === range.nodeCount - 1
          ? range.endLine
          : Math.max(startLine, range.startLine + Math.floor(((k + 1) * span) / range.nodeCount) - 1);
      entries.push(toEntry(blocks[cursor++]!, startLine, endLine));
    }
  }
  return entries;
}

/**
 * Lexer 1:1 매칭이 깨지거나 선택 영역 부분 퇴고일 때의 안전 폴백.
 * 각 블록을 개별 직렬화(불가하면 텍스트 줄 수)해 상대 비율로 1..totalLines에 분배한다.
 */
function buildByFallback(
  markdown: MarkdownLike | undefined,
  totalLines: number,
  blocks: readonly TopBlock[],
): BlockLineEntry[] {
  if (blocks.length === 0) return [];
  const weights = blocks.map((block) => {
    if (markdown?.serialize) {
      try {
        const serialized = markdown.serialize({ type: "doc", content: [block.node.toJSON() as JSONContent] }).trim();
        if (serialized) return lineCountOf(serialized);
      } catch {
        // 직렬화가 안 되면 텍스트 줄 수로 폴백한다.
      }
    }
    return Math.max(1, lineCountOf(block.node.textContent));
  });

  // 블록 사이 빈 줄(1줄)을 포함한 추정 총 줄 수
  const estimatedTotal = weights.reduce((sum, w) => sum + w, 0) + Math.max(0, blocks.length - 1);
  const scale = totalLines / Math.max(1, estimatedTotal);

  let cursor = 0;
  return blocks.map((block, index) => {
    const startLine = Math.max(1, Math.min(totalLines, Math.floor(cursor * scale) + 1));
    cursor += weights[index]!;
    const endLine =
      index === blocks.length - 1
        ? totalLines
        : Math.max(startLine, Math.min(totalLines, Math.round(cursor * scale)));
    cursor += 1;
    return toEntry(block, startLine, endLine);
  });
}

/**
 * 퇴고 요청 시점의 원문(context.text)과 현재 ProseMirror 최상위 블록 사이의 줄 번호 매핑을 만든다.
 */
export function buildReviseLineMap(editor: Editor, context: EditorContext): ReviseLineMap {
  const totalLines = lineCountOf(context.text);
  const blocks = collectTopBlocks(editor.state.doc, context.from, context.to, context.hasSelection);
  const markdown = (editor as unknown as { markdown?: MarkdownLike }).markdown;
  const entries =
    (!context.hasSelection && markdown ? buildByLexer(markdown, context.text, blocks) : null) ??
    buildByFallback(markdown, totalLines, blocks);

  return {
    entries,
    totalLines,
    hasSelection: context.hasSelection,
    selectionFrom: context.from,
    selectionTo: context.to,
  };
}

function normalizeHeadingTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * 섹션의 (startLine, endLine)에 해당하는 ProseMirror 블록 목록을 찾는다.
 * splitOversized(동일 제목 조각)와 병합 섹션("A · B (+1)")도 줄 번호 기준으로 정확히 구분하고,
 * 예외 시에만 제목 일치·가장 가까운 줄 블록으로 폴백한다.
 */
export function resolveSectionBlocks(
  map: ReviseLineMap,
  section: { startLine: number; endLine: number; title?: string },
): BlockLineEntry[] {
  if (map.entries.length === 0) return [];
  const start = Math.max(1, section.startLine);
  const end = Math.max(start, section.endLine);

  const overlapped = map.entries.filter((entry) => entry.startLine <= end && entry.endLine >= start);
  if (overlapped.length > 0) return overlapped;

  // 폴백 1: 병합 제목("A · B (+1)")의 첫 제목 또는 전체 제목으로 헤딩 매칭
  const rawTitle = section.title?.trim() ?? "";
  if (rawTitle) {
    const candidates = [rawTitle, rawTitle.split(" · ")[0] ?? ""].map(normalizeHeadingTitle).filter(Boolean);
    const headingIdx = map.entries.findIndex(
      (entry) => entry.isHeading && candidates.includes(normalizeHeadingTitle(entry.headingText)),
    );
    if (headingIdx >= 0) {
      const matched: BlockLineEntry[] = [map.entries[headingIdx]!];
      for (let i = headingIdx + 1; i < map.entries.length; i++) {
        if (map.entries[i]!.isHeading) break;
        matched.push(map.entries[i]!);
      }
      return matched;
    }
  }

  // 폴백 2: 줄 번호 거리 기준 가장 가까운 블록
  let best = map.entries[0]!;
  let bestDist = Math.abs(best.startLine - start);
  for (let i = 1; i < map.entries.length; i++) {
    const entry = map.entries[i]!;
    const dist = Math.abs(entry.startLine - start);
    if (dist < bestDist) {
      best = entry;
      bestDist = dist;
    }
  }
  return [best];
}

/**
 * 섹션 내 블록 배열에서 현재 상태와 진행률(0~100)에 맞는 핵심 문단(블록)을 고른다.
 */
export function pickActiveBlock(
  blocks: readonly BlockLineEntry[],
  status: ReviseSectionStatus | ReviseStage,
  percent: number,
): { entry: BlockLineEntry; index: number } | null {
  if (blocks.length === 0) return null;
  if (status === "pending" || status === "analyzing" || status === "reading") {
    return { entry: blocks[0]!, index: 0 };
  }
  if (status === "done" || status === "notes" || status === "suggestions") {
    const last = blocks.length - 1;
    return { entry: blocks[last]!, index: last };
  }
  const clamped = Math.max(0, Math.min(99, percent));
  const index = Math.min(blocks.length - 1, Math.floor((clamped / 100) * blocks.length));
  return { entry: blocks[index]!, index };
}

function syntheticRect(coords: { left: number; right: number; top: number; bottom: number }): DOMRect {
  const width = Math.max(1, coords.right - coords.left);
  const height = Math.max(1, coords.bottom - coords.top);
  return {
    x: coords.left,
    y: coords.top,
    left: coords.left,
    top: coords.top,
    right: coords.left + width,
    bottom: coords.top + height,
    width,
    height,
    toJSON() {
      return {};
    },
  } as DOMRect;
}

function measureEntry(editor: Editor, entry: BlockLineEntry): { element: HTMLElement | null; rect: DOMRect | null } {
  const docSize = editor.state.doc.content.size;
  if (entry.pos < 0 || entry.pos >= docSize) return { element: null, rect: null };

  const dom = editor.view.nodeDOM(entry.pos);
  if (dom instanceof HTMLElement) {
    const rect = dom.getBoundingClientRect();
    // TitleEcho 숨김 h1(.title-echo)은 display: none이라 width/height가 0이다.
    if (rect.height > 0 && rect.width > 0) return { element: dom, rect };
    if (dom.classList.contains("title-echo")) return { element: null, rect: null };
  }

  try {
    const inside = Math.min(entry.pos + 1, docSize);
    const coords = editor.view.coordsAtPos(inside);
    if (Number.isFinite(coords.top) && Number.isFinite(coords.bottom) && coords.bottom > coords.top) {
      return { element: dom instanceof HTMLElement ? dom : null, rect: syntheticRect(coords) };
    }
  } catch {
    // 좌표를 잴 수 없으면 null
  }
  return { element: null, rect: null };
}

/**
 * 블록 목록에서 화면에 실제로 보이는 DOM 요소와 BoundingClientRect를 찾는다.
 * 본문 첫 줄이 TitleEcho로 숨겨진 h1(height === 0)이면 같은 섹션의 다음 표시 블록 또는 NoteTitle로 안전 폴백한다.
 */
export function resolveVisibleBlockTarget(
  editor: Editor,
  blocks: readonly BlockLineEntry[],
  preferredIndex = 0,
): VisibleBlockTarget | null {
  if (editor.isDestroyed || blocks.length === 0) return null;
  const clamped = Math.max(0, Math.min(blocks.length - 1, preferredIndex));

  // 선호 블록 → 뒤쪽 블록 → 앞쪽 블록 순서로 실제 보이는 요소 탐색
  const order: number[] = [clamped];
  for (let i = clamped + 1; i < blocks.length; i++) order.push(i);
  for (let i = clamped - 1; i >= 0; i--) order.push(i);

  for (const idx of order) {
    const entry = blocks[idx]!;
    const measured = measureEntry(editor, entry);
    if (measured.rect) return { entry, element: measured.element, rect: measured.rect };
  }

  // 섹션 전체가 숨김 TitleEcho h1 하나뿐이면 위쪽 NoteTitle 영역으로 폴백
  const titleEl = editor.view.dom.closest<HTMLElement>("[data-note-column]")?.querySelector<HTMLElement>("textarea");
  if (titleEl) {
    const rect = titleEl.getBoundingClientRect();
    if (rect.height > 0 && rect.width > 0) return { entry: blocks[clamped]!, element: titleEl, rect };
  }

  return null;
}
