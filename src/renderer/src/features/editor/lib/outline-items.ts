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

export interface MinimapTextMatch {
  start: number;
  end: number;
}

export interface MinimapSearchResult {
  item: MinimapItem;
  titleMatch: MinimapTextMatch | null;
  previewMatch: MinimapTextMatch | null;
}

const MAX_PREVIEW_CHARS = 180;
const MAX_TITLE_CHARS = 120;
const MAX_PREVIEW_BLOCKS = 2;
/** 화면 위쪽 기준선(px). 이 안으로 올라온 마지막 항목을 지금 읽는 위치로 본다. */
export const IN_VIEW_THRESHOLD_PX = 120;

/** Orca NativeChatMessageRail 기준 상수 */
export const RAIL_MAX_TICKS = 20;
export const RAIL_MIN_TICKS = 3;
/** 눈금 하나의 세로 간격(px): 2px 눈금 위아래 4.5px 여백 (Orca NATIVE_CHAT_RAIL_TICK_PITCH_PX) */
export const RAIL_TICK_PITCH_PX = 11;
/** 중앙 정렬 레일이 화면 높이의 최대 70%만 차지하도록 제한 */
const RAIL_MAX_HEIGHT_SHARE = 0.7;
/** 원통 투영 반각(rad) — Orca native-chat-rail-wheel.ts의 HALF_ARC = 1.06 */
const HALF_ARC = 1.06;
const WHEEL_STEP_PX = 48;
const NOTCH_DELTA = 120;

const collapseWhitespace = (text: string) => text.replace(/\s+/g, " ").trim();

function truncate(text: string, max: number) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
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

/** 줄바꿈이나 문장 경계로 블록 텍스트를 제목과 1~2줄 미리보기로 나눈다. */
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
  // 항목은 위에서 아래로 놓이므로 이분 탐색으로 몇 개만 잰다 (스크롤 중 프레임마다 불린다).
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const dom = resolveNodeElement(editor, items[middle]!.pos);
    if (dom && dom.getBoundingClientRect().top - top <= threshold) low = middle + 1;
    else high = middle;
  }
  return items[low - 1]?.pos ?? null;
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

/** 화면 높이에 맞춰 한 번에 표시할 수 있는 최대 눈금 개수 (Orca nativeChatRailTickCapacity) */
export function railTickCapacity(paneHeight: number): number {
  const fit = Math.floor((paneHeight * RAIL_MAX_HEIGHT_SHARE) / RAIL_TICK_PITCH_PX);
  return Math.min(RAIL_MAX_TICKS, Math.max(RAIL_MIN_TICKS, fit));
}

/**
 * 항목 수가 maxTicks를 넘을 때 양 끝·활성·포커스 항목을 반드시 유지하면서 고르게 샘플링한다.
 * (Orca selectNativeChatRailTicks 동일 알고리즘)
 */
export function selectRailTicks(
  items: readonly MinimapItem[],
  keepPositions: readonly (number | null)[] = [],
  maxTicks = RAIL_MAX_TICKS,
): MinimapItem[] {
  if (items.length <= maxTicks) return [...items];

  const maxIndex = items.length - 1;
  const sampled = new Set<number>();
  for (let slot = 0; slot < maxTicks; slot += 1) {
    sampled.add(Math.round((slot * maxIndex) / (maxTicks - 1)));
  }

  const kept = new Set<number>([0, maxIndex]);
  for (const pos of keepPositions) {
    if (pos === null) continue;
    const index = items.findIndex((item) => item.pos === pos);
    if (index >= 0) kept.add(index);
  }
  for (const keep of kept) {
    if (sampled.has(keep)) continue;
    sampled.add(keep);
    let evict: number | null = null;
    let evictDistance = Number.POSITIVE_INFINITY;
    for (const index of sampled) {
      const distance = Math.abs(index - keep);
      if (!kept.has(index) && distance < evictDistance) {
        evict = index;
        evictDistance = distance;
      }
    }
    if (evict !== null) sampled.delete(evict);
  }

  return Array.from(sampled)
    .sort((left, right) => left - right)
    .map((index) => items[index]!);
}

/** 원통 투영 눈금 휠 전체 높이(px) */
export function railWheelHeight(count: number): number {
  return count * RAIL_TICK_PITCH_PX;
}

/** 원통 호 위에서 slot의 세로 좌표(px) (Orca railWheelY) */
export function railWheelY(slot: number, count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return slot * RAIL_TICK_PITCH_PX;
  const half = railWheelHeight(count) / 2;
  const angle = ((slot * 2) / count - 1) * HALF_ARC;
  return half * (1 + Math.sin(angle) / Math.sin(HALF_ARC));
}

/** 원통 호 위에서 slot 중심의 깊이 계수(0~1) — 가장자리로 갈수록 좁고 옅어짐 (Orca railWheelDepth) */
export function railWheelDepth(slot: number, count: number): number {
  if (count <= 1) return 1;
  return Math.cos((((slot + 0.5) * 2) / count - 1) * HALF_ARC);
}

/** 마우스 휠 노치와 트랙패드 스크롤을 항목 이동 단위로 변환 (Orca railWheelSteps) */
export function railWheelSteps(event: WheelEvent, pageSize: number): number {
  const { deltaMode, deltaY } = event;
  if (deltaMode === WheelEvent.DOM_DELTA_PAGE) return deltaY * pageSize;
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) return Math.sign(deltaY) * Math.max(1, Math.round(Math.abs(deltaY) / 3));
  if ("wheelDeltaY" in event && typeof (event as { wheelDeltaY?: unknown }).wheelDeltaY === "number") {
    const wheelDeltaY = (event as { wheelDeltaY: number }).wheelDeltaY;
    const notches = Math.abs(wheelDeltaY) / NOTCH_DELTA;
    if (notches > 0 && Number.isInteger(notches)) return Math.sign(deltaY) * notches;
  }
  return deltaY / WHEEL_STEP_PX;
}

function findMatch(text: string, needle: string): MinimapTextMatch | null {
  const at = text.toLowerCase().indexOf(needle);
  return at === -1 ? null : { start: at, end: at + needle.length };
}

/** 제목 또는 본문 미리보기에서 검색어와 일치하는 항목과 강조 범위를 돌려준다. */
export function filterMinimapItems(items: readonly MinimapItem[], query: string): MinimapSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return items.map((item) => ({ item, titleMatch: null, previewMatch: null }));
  }
  const results: MinimapSearchResult[] = [];
  for (const item of items) {
    const titleMatch = findMatch(item.title, needle);
    const previewMatch = findMatch(item.preview, needle);
    if (titleMatch || previewMatch) {
      results.push({ item, titleMatch, previewMatch });
    }
  }
  return results;
}

/**
 * 눈금 너비(px): Orca의 촘촘한 2px 눈금 비율(닫힘 8~12px / 펼침 12~16px / 선택 20px)을 유지하면서
 * 상위 헤딩은 길게, 하위 헤딩은 짧게 계층을 구분한다.
 */
export function tickWidthForItem(
  item: Pick<MinimapItem, "kind" | "level">,
  topLevel: number,
  state: "idle" | "active" | "expanded" | "selected",
): number {
  const depth = item.kind === "heading" ? Math.max(0, item.level - topLevel) : 1;
  if (state === "selected") {
    return depth === 0 ? 20 : depth === 1 ? 18 : 16;
  }
  if (state === "active") {
    return depth === 0 ? 15 : depth === 1 ? 12 : 10;
  }
  if (state === "expanded") {
    return depth === 0 ? 16 : depth === 1 ? 13 : 10;
  }
  // idle (닫힘 상태 비활성 눈금)
  return depth === 0 ? 11 : depth === 1 ? 8 : 6;
}
