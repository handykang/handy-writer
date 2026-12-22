export const LAMP_RAIL_BOTTOM_RATIO = 0.24;
export const LAMP_CARET_ABOVE_RAIL_PX = 22;
export const LAMP_CARRIAGE_WIDTH_PX = 58;
export const LAMP_RAIL_EDGE_PADDING_PX = 40;
export const CARRIAGE_RETURN_DELTA_PX = 72;

export type CarriageMotion = "instant" | "typing" | "return";

/** 램프 캐리지 X좌표를 컨테이너 좌우 여백 안으로 안전하게 제한한다. */
export function clampCarriageX(rawX: number, containerWidth: number, padding = LAMP_RAIL_EDGE_PADDING_PX): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return padding;
  const maxPadding = Math.max(0, Math.min(padding, containerWidth / 2));
  const minX = maxPadding;
  const maxX = Math.max(minX, containerWidth - maxPadding);
  if (!Number.isFinite(rawX)) return (minX + maxX) / 2;
  return Math.round(Math.min(maxX, Math.max(minX, rawX)));
}

/** 이전/다음 캐리지 X좌표로 이동 성격을 판별한다 (초기 배치 · 타이핑 추적 · 캐리지 리턴). */
export function computeCarriageMotion(prevX: number | null, nextX: number, reducedMotion: boolean): CarriageMotion {
  if (reducedMotion || prevX === null || !Number.isFinite(prevX)) return "instant";
  if (prevX - nextX >= CARRIAGE_RETURN_DELTA_PX) return "return";
  return "typing";
}

export interface RailScrollOptions {
  railBottomRatio?: number;
  caretAboveRailPx?: number;
}

/** 현재 커서 하단이 하단 레일 바로 위(기본 22px)에 오도록 필요한 scrollTop 보정량을 계산한다. */
export function computeRailScrollDelta(
  caretBottom: number,
  scrollerTop: number,
  scrollerHeight: number,
  { railBottomRatio = LAMP_RAIL_BOTTOM_RATIO, caretAboveRailPx = LAMP_CARET_ABOVE_RAIL_PX }: RailScrollOptions = {},
): number {
  if (!Number.isFinite(caretBottom) || !Number.isFinite(scrollerTop) || !Number.isFinite(scrollerHeight) || scrollerHeight <= 0) {
    return 0;
  }
  const railTop = scrollerTop + scrollerHeight * (1 - railBottomRatio);
  const targetCaretBottom = railTop - caretAboveRailPx;
  return caretBottom - targetCaretBottom;
}

export interface CaretViewLike {
  coordsAtPos: (pos: number) => { left: number; right: number };
  state: { selection: { from: number } };
}

export interface CaretRectLike {
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface ResolveCaretXOptions {
  isComposing?: boolean;
  fallbackX?: number | null;
  domSelectionRect?: CaretRectLike | null;
}

/** ProseMirror coordsAtPos와 한글 IME 조합 중 DOM rect를 조합해 안정적인 커서 X좌표를 구한다. */
export function resolveCaretViewportX(
  view: CaretViewLike,
  containerLeft: number,
  { isComposing = false, fallbackX = null, domSelectionRect = null }: ResolveCaretXOptions = {},
): number | null {
  if (isComposing && domSelectionRect) {
    const { right, width, height } = domSelectionRect;
    if (Number.isFinite(right) && right > 0 && (width > 0 || height > 0)) {
      return right - containerLeft;
    }
  }
  try {
    const coords = view.coordsAtPos(view.state.selection.from);
    if (Number.isFinite(coords.left) && (coords.left > 0 || coords.right > 0)) {
      const anchor = Number.isFinite(coords.right) && coords.right >= coords.left ? coords.right : coords.left;
      return anchor - containerLeft;
    }
  } catch {
    // 문서 갱신·포커스 전환 직후 coordsAtPos가 일시적으로 실패하면 직전 위치를 유지한다.
  }
  return fallbackX;
}
