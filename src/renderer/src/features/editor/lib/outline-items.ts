import { isTitleHeading } from "@shared/title-heading";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";

import type { HeadingItem } from "@/entities/note/model/use-editor-bridge";

/** 우측 눈금 미니맵과 미리보기 팝오버에 표시하는 문서 항목 하나 */
export interface MinimapItem {
  /** ProseMirror 문서 내 노드 시작 위치 */
  pos: number;
  /** 제목 기준이면 "heading", 제목이 없는 문서의 문단/블록 폴백이면 "block" */
  kind: "heading" | "block";
  /** 제목 수준(1~6). 블록 폴백에서는 1 */
  level: number;
  /** 목록·미리보기의 주 제목 */
  title: string;
  /** 제목 바로 아래 본문(또는 블록의 이어지는 내용) 첫 1~2줄 미리보기 */
  preview: string;
}

export interface VisibleWindow {
  start: number;
  end: number;
  hiddenAbove: number;
  hiddenBelow: number;
}

const MAX_PREVIEW_CHARS = 180;
const MAX_TITLE_CHARS = 120;
const MAX_PREVIEW_BLOCKS = 2;
/** 화면 위쪽 기준선(px). 이 안으로 올라온 마지막 항목을 지금 읽는 위치로 본다. */
export const IN_VIEW_THRESHOLD_PX = 120;

const collapseWhitespace = (text: string) => text.replace(/\s+/g, " ").trim();

function truncate(text: string, max: number) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** 블록 노드에서 읽을 수 있는 짧은 텍스트를 뽑는다 (이미지/임베드만 있는 문단도 라벨·파일명으로 표시). */
function extractBlockText(node: ProseMirrorNode): string {
  const direct = collapseWhitespace(node.textContent);
  if (direct) return direct;
  let fallback = "";
  node.descendants((child) => {
    if (fallback) return false;
    if (child.type.name === "embed") {
      const label = typeof child.attrs["label"] === "string" ? child.attrs["label"].trim() : "";
      const target = typeof child.attrs["target"] === "string" ? child.attrs["target"].trim() : "";
      fallback = label || target;
      return false;
    }
    return true;
  });
  return collapseWhitespace(fallback);
}

/** 코드블록처럼 줄바꿈이 의미 있는 노드에서 첫 줄과 나머지 줄을 나눈다. */
function splitBlockTitleAndPreview(node: ProseMirrorNode, text: string): { title: string; preview: string } {
  const rawLines = node.textContent
    .split(/\r?\n/)
    .map((line) => collapseWhitespace(line))
    .filter(Boolean);
  if (rawLines.length >= 2) {
    return {
      title: truncate(rawLines[0]!, MAX_TITLE_CHARS),
      preview: truncate(rawLines.slice(1).join(" "), MAX_PREVIEW_CHARS),
    };
  }
  // 한 줄 문단이면 첫 문장과 뒤 문장으로 나누어 제목·미리보기를 자연스럽게 구성한다.
  const sentenceBreak = /([.!?。…])\s+(.+)/.exec(text);
  if (sentenceBreak && sentenceBreak.index !== undefined) {
    const end = sentenceBreak.index + sentenceBreak[1]!.length;
    const head = text.slice(0, end).trim();
    const rest = text.slice(end).trim();
    if (head.length >= 4 && rest.length >= 4) {
      return {
        title: truncate(head, MAX_TITLE_CHARS),
        preview: truncate(rest, MAX_PREVIEW_CHARS),
      };
    }
  }
  return { title: truncate(text, MAX_TITLE_CHARS), preview: "" };
}

/** 본문 첫 줄의 숨김 제목(글 제목과 같은 h1)이나 빈 제목을 거른다. */
function isVisibleHeading(node: ProseMirrorNode, index: number, noteName: string): boolean {
  if (node.type.name !== "heading") return false;
  if (index === 0 && isTitleHeading(node.textContent, noteName)) return false;
  return node.textContent.trim() !== "";
}

function resolveNodeElement(editor: Editor, pos: number): HTMLElement | null {
  if (pos < 0 || pos >= editor.state.doc.content.size) return null;
  const dom = editor.view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
}

/** 글의 제목 목록(#, ##, …). 본문 첫 줄이 글 제목과 같은 숨김 h1이면 제외한다. */
export function listEditorHeadings(editor: Editor, noteName: string): HeadingItem[] {
  const headings: HeadingItem[] = [];
  editor.state.doc.forEach((node, pos, index) => {
    if (!isVisibleHeading(node, index, noteName)) return;
    headings.push({ level: Number(node.attrs["level"]), text: node.textContent.trim(), pos });
  });
  return headings;
}

/**
 * 우측 미니맵용 항목을 뽑는다.
 * 제목이 있으면 제목 + 바로 아래 본문 1~2블록 미리보기를 만들고,
 * 제목이 없는 문서에서는 비어 있지 않은 최상위 블록 기준으로 폴백한다.
 */
export function listMinimapItems(editor: Editor, noteName: string): MinimapItem[] {
  const topBlocks: { node: ProseMirrorNode; pos: number; index: number }[] = [];
  editor.state.doc.forEach((node, pos, index) => {
    topBlocks.push({ node, pos, index });
  });

  const headingIndices: number[] = [];
  for (let i = 0; i < topBlocks.length; i++) {
    const { node, index } = topBlocks[i]!;
    if (isVisibleHeading(node, index, noteName)) headingIndices.push(i);
  }

  if (headingIndices.length > 0) {
    return headingIndices.map((idx) => {
      const { node, pos } = topBlocks[idx]!;
      const previewParts: string[] = [];
      let totalLen = 0;
      for (let j = idx + 1; j < topBlocks.length && previewParts.length < MAX_PREVIEW_BLOCKS; j++) {
        const next = topBlocks[j]!.node;
        if (next.type.name === "heading") break;
        const snippet = extractBlockText(next);
        if (!snippet) continue;
        previewParts.push(snippet);
        totalLen += snippet.length;
        if (totalLen >= MAX_PREVIEW_CHARS) break;
      }
      return {
        pos,
        kind: "heading",
        level: Number(node.attrs["level"]),
        title: node.textContent.trim(),
        preview: truncate(previewParts.join(" "), MAX_PREVIEW_CHARS),
      };
    });
  }

  // 제목이 없는 짧은 메모·노트: 최상위 비어 있지 않은 블록 기준 폴백
  const fallbackItems: MinimapItem[] = [];
  for (const { node, pos, index } of topBlocks) {
    if (index === 0 && node.type.name === "heading" && isTitleHeading(node.textContent, noteName)) continue;
    const text = extractBlockText(node);
    if (!text) continue;
    const { title, preview } = splitBlockTitleAndPreview(node, text);
    fallbackItems.push({ pos, kind: "block", level: 1, title, preview });
  }
  return fallbackItems;
}

/** 커서가 속한 항목의 위치 (커서 위 또는 같은 위치의 마지막 항목) */
export function findActivePosByCursor(editor: Editor, items: readonly { pos: number }[]): number | null {
  const from = editor.state.selection.from;
  let current: number | null = null;
  for (const item of items) {
    if (item.pos <= from) current = item.pos;
    else break;
  }
  return current;
}

/** 스크롤 화면 맨 위쪽 기준선(<= threshold)까지 올라온 마지막 항목의 위치 */
export function findActivePosInView(
  editor: Editor,
  items: readonly { pos: number }[],
  scroller: HTMLElement | null,
  threshold = IN_VIEW_THRESHOLD_PX,
): number | null {
  const top = scroller?.getBoundingClientRect().top ?? 0;
  let current: number | null = null;
  for (const item of items) {
    const dom = resolveNodeElement(editor, item.pos);
    if (dom && dom.getBoundingClientRect().top - top <= threshold) current = item.pos;
  }
  return current;
}

/**
 * 해당 항목으로 커서를 옮기고(TipTap 기본 scrollIntoView는 꺼서 덮어쓰기 방지)
 * 대상 블록을 화면 맨 위로 부드럽게 스크롤한다.
 */
export function focusEditorItem(editor: Editor, pos: number, options?: { headingOnly?: boolean }): boolean {
  if (pos < 0 || pos >= editor.state.doc.content.size) return false;
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  if (options?.headingOnly && node.type.name !== "heading") return false;

  if (node.isTextblock) {
    editor.chain().focus(undefined, { scrollIntoView: false }).setTextSelection(pos + node.nodeSize - 1).run();
  } else {
    const inside = Math.min(pos + 1, editor.state.doc.content.size);
    const resolved = editor.state.doc.resolve(inside);
    const sel = TextSelection.near(resolved, 1);
    editor.chain().focus(undefined, { scrollIntoView: false }).setTextSelection(sel.from).run();
  }

  resolveNodeElement(editor, pos)?.scrollIntoView({ block: "start", behavior: "smooth" });
  return true;
}

/** 각 항목의 문서 내 세로 위치 비율(0~1)을 실제 DOM 좌표로 계산한다. */
export function computeTickRatios(editor: Editor, items: readonly { pos: number }[], scroller: HTMLElement): number[] {
  if (items.length === 0) return [];
  const scrollerRect = scroller.getBoundingClientRect();
  const totalHeight = Math.max(scroller.scrollHeight, scroller.clientHeight, 1);
  return items.map((item, index) => {
    const dom = resolveNodeElement(editor, item.pos);
    if (!dom) return items.length === 1 ? 0 : index / (items.length - 1);
    const docY = dom.getBoundingClientRect().top - scrollerRect.top + scroller.scrollTop;
    return Math.min(1, Math.max(0, docY / totalHeight));
  });
}

/**
 * 비율(0~1)을 트랙 높이(px) 좌표로 배치하되, 인접 눈금이 겹치지 않도록 최소 간격을 보장한다.
 * 항목 수가 많아도 트랙 범위 [0, trackHeight] 밖으로 넘치지 않는다.
 */
export function layoutTickPositions(ratios: readonly number[], trackHeight: number, minGap = 6): number[] {
  const count = ratios.length;
  if (count === 0) return [];
  const height = Math.max(0, trackHeight);
  if (count === 1) return [Math.min(height, Math.max(0, ratios[0]! * height))];

  const gap = Math.min(minGap, height / (count - 1));
  const ys = ratios.map((ratio) => Math.min(height, Math.max(0, ratio * height)));

  for (let i = 1; i < count; i++) {
    if (ys[i]! < ys[i - 1]! + gap) ys[i] = ys[i - 1]! + gap;
  }
  if (ys[count - 1]! > height) {
    ys[count - 1] = height;
    for (let i = count - 2; i >= 0; i--) {
      if (ys[i]! > ys[i + 1]! - gap) ys[i] = ys[i + 1]! - gap;
    }
  }
  return ys.map((y) => Math.min(height, Math.max(0, y)));
}

/** 트랙 안 세로 좌표(localY)에서 가장 가까운 눈금 인덱스를 찾는다. */
export function findNearestTickIndex(positions: readonly number[], localY: number): number {
  if (positions.length === 0) return -1;
  let bestIndex = 0;
  let bestDist = Math.abs(positions[0]! - localY);
  for (let i = 1; i < positions.length; i++) {
    const dist = Math.abs(positions[i]! - localY);
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }
  return bestIndex;
}

/** 제목 또는 본문 미리보기에서 검색어에 일치하는 항목만 거른다. */
export function filterMinimapItems(items: readonly MinimapItem[], query: string): MinimapItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...items];
  return items.filter(
    (item) => item.title.toLowerCase().includes(needle) || item.preview.toLowerCase().includes(needle),
  );
}

/** 긴 목록에서 기준 항목(focusIndex) 중심으로 보여 줄 구간과 위·아래 숨겨진 개수를 계산한다. */
export function computeVisibleWindow(total: number, focusIndex: number, maxVisible: number): VisibleWindow {
  if (total <= 0 || maxVisible <= 0) return { start: 0, end: 0, hiddenAbove: 0, hiddenBelow: 0 };
  if (total <= maxVisible) return { start: 0, end: total, hiddenAbove: 0, hiddenBelow: 0 };

  const clampedFocus = Math.min(total - 1, Math.max(0, focusIndex));
  const half = Math.floor(maxVisible / 2);
  let start = clampedFocus - half;
  if (start < 0) start = 0;
  if (start + maxVisible > total) start = total - maxVisible;
  const end = start + maxVisible;
  return { start, end, hiddenAbove: start, hiddenBelow: total - end };
}

/** 눈금 너비(px): 상위 제목은 길게, 하위 제목은 짧게 계층을 구분하고 활성/호버 시 강조한다. */
export function tickWidthForItem(
  item: Pick<MinimapItem, "kind" | "level">,
  topLevel: number,
  state: "idle" | "hovered" | "active",
): number {
  if (item.kind === "block") {
    return state === "active" ? 14 : state === "hovered" ? 12 : 10;
  }
  const depth = Math.max(0, item.level - topLevel);
  const base = depth === 0 ? 13 : depth === 1 ? 9 : 6;
  const boost = state === "active" ? 3 : state === "hovered" ? 2 : 0;
  return base + boost;
}
