import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import type { MinimapItem, MinimapSearchResult, MinimapTextMatch } from "../lib/outline-items";

const NEIGHBORS = 3;
const ROW_PX = 24; // h-6
const SEARCH_NEIGHBORS = 12;
const SEARCH_ROW_PX = 28; // h-7
const SEARCH_HEADER_PX = 40; // h-10
const INSET_PX = 8;
const DEFAULT_FOCUS_HEIGHT_PX = 84;
const CARD_WIDTH = 336;
const REEL_MOTION = "motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out";

export interface ScrollPeekSearchState {
  panelId: string;
  query: string;
  positions: ReadonlyMap<number, number>;
  onQuery: (value: string) => void;
  onMove: (index: number) => void;
  onClose: () => void;
  onFocusLeave: () => void;
}

function searchRows(count: number): number {
  return Math.min(Math.max(0, count - 1), SEARCH_NEIGHBORS);
}

/** 검색 모드에서 눈금 레일을 검색 카드 본문 중앙에 맞추기 위한 top 비율(px) */
export function railSearchCenterTop(paneHeight: number, total: number, count: number, minTop: number): number {
  const totalHeight = SEARCH_HEADER_PX + 2 * INSET_PX + DEFAULT_FOCUS_HEIGHT_PX + searchRows(total) * SEARCH_ROW_PX;
  const top = Math.max(minTop, (paneHeight - totalHeight) / 2);
  const center = SEARCH_HEADER_PX + INSET_PX + DEFAULT_FOCUS_HEIGHT_PX / 2 + (searchRows(count) * SEARCH_ROW_PX) / 2;
  return Math.min(paneHeight / 2, top + center);
}

function renderHighlighted(text: string, match: MinimapTextMatch | null): React.ReactNode {
  if (!match) return text;
  return (
    <>
      {text.slice(0, match.start)}
      <mark className="bg-transparent p-0 font-semibold text-primary">
        {text.slice(match.start, match.end)}
      </mark>
      {text.slice(match.end)}
    </>
  );
}

/**
 * Orca NativeChatRailSearch 구조:
 * 돋보기를 눌렀을 때 미리보기 카드 상단에 나타나는 검색 바(입력 + 결과 수 + 이전/다음 + 닫기).
 */
function ScrollPeekSearchBar({
  search,
  index,
  count,
  onEnter,
}: {
  search: ScrollPeekSearchState;
  index: number;
  count: number;
  onEnter: () => void;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const iconBtn =
    "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35 disabled:hover:bg-transparent";

  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border pr-2 pl-3 motion-safe:animate-in motion-safe:fade-in-0">
      <Search className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={inputRef}
        type="text"
        autoComplete="off"
        value={search.query}
        placeholder={t("항목 찾기…")}
        aria-label={t("항목 필터")}
        data-testid="minimap-search-input"
        role="combobox"
        aria-controls={`${search.panelId}-list`}
        aria-expanded
        aria-autocomplete="list"
        aria-activedescendant={count ? `${search.panelId}-option-${index}` : undefined}
        onChange={(event) => search.onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (search.query) search.onQuery("");
            else search.onClose();
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            search.onMove(index + (event.key === "ArrowDown" ? 1 : -1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            onEnter();
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
      />
      {search.query.trim() && (
        <span role="status" className="pr-1 text-xs text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("이전 결과")}
        title={t("이전 결과")}
        disabled={index <= 0}
        onClick={() => search.onMove(index - 1)}
        className={iconBtn}
      >
        <ChevronUp className="size-3.5" />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("다음 결과")}
        title={t("다음 결과")}
        disabled={index >= count - 1}
        onClick={() => search.onMove(index + 1)}
        className={iconBtn}
      >
        <ChevronDown className="size-3.5" />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("닫기")}
        title={t("닫기 (Esc)")}
        onClick={search.onClose}
        className={iconBtn}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * Orca NativeChatRailPreview 구조:
 * 눈금 바 왼쪽에 뜨는 플로팅 카드. 위/아래 주변 항목은 투명 그라데이션으로 부드럽게 흐려지고,
 * 가운데 현재 호버/선택 항목은 강조 배경(bg-accent/60) + 진한 제목 + 바로 아래 1~2줄 본문 미리보기를 보여 준다.
 */
export function ScrollPeekPreview({
  items,
  results,
  topLevel,
  index,
  offset,
  open,
  paneHeight,
  paneWidth,
  rightOffset,
  minTop,
  search,
  onPick,
  onPointerEnter,
  onPointerLeave,
  previewRef,
}: {
  items: readonly MinimapItem[];
  results: readonly MinimapSearchResult[] | null;
  topLevel: number;
  index: number;
  offset: number;
  open: boolean;
  paneHeight: number;
  paneWidth: number;
  rightOffset: number;
  minTop: number;
  search: ScrollPeekSearchState | null;
  onPick: (item: MinimapItem) => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  previewRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useT();
  const focusMeasureRef = useRef<HTMLSpanElement | null>(null);
  const [focusHeight, setFocusHeight] = useState(DEFAULT_FOCUS_HEIGHT_PX);

  useEffect(() => {
    if (!open || !focusMeasureRef.current) return;
    const el = focusMeasureRef.current;
    const sync = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setFocusHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, index, items.length]);

  if (!open) return null;

  const rowPx = search ? SEARCH_ROW_PX : ROW_PX;
  const available = Math.max(0, items.length - 1);
  const clampedIndex = items.length === 0 ? -1 : Math.min(items.length - 1, Math.max(0, index));
  const before = Math.max(0, clampedIndex);
  const after = Math.max(0, available - before);
  const searchCount = searchRows(items.length);
  const above = search
    ? Math.min(before, Math.max(Math.floor(SEARCH_NEIGHBORS / 2), searchCount - after))
    : Math.min(before, NEIGHBORS);
  const below = search ? Math.max(0, searchCount - above) : Math.min(after, NEIGHBORS);

  const halfFocus = focusHeight / 2;
  const centerExtent = halfFocus + INSET_PX + above * rowPx;
  const tailExtent = halfFocus + INSET_PX + below * rowPx;
  const headerPx = search ? SEARCH_HEADER_PX : 0;
  const rawHeight = items.length === 0 ? SEARCH_HEADER_PX + 80 : centerExtent + tailExtent + headerPx;
  const maxHeight = Math.max(96, paneHeight - minTop - 8);
  const height = Math.min(maxHeight, rawHeight);

  const targetTop = search
    ? Math.max(minTop, (paneHeight - (SEARCH_HEADER_PX + 2 * INSET_PX + DEFAULT_FOCUS_HEIGHT_PX + searchRows(search.positions.size) * SEARCH_ROW_PX)) / 2)
    : paneHeight / 2 + offset - centerExtent;
  const top = Math.min(Math.max(minTop, paneHeight - height - 8), Math.max(minTop, targetTop));
  const width = Math.min(CARD_WIDTH, Math.max(220, paneWidth - rightOffset - 16));

  const bodyHeight = Math.max(focusHeight, height - headerPx);
  const anchorTop = Math.min(
    Math.max(bodyHeight / 2, bodyHeight - halfFocus),
    Math.max(Math.min(bodyHeight / 2, halfFocus), search ? Math.min(centerExtent, Math.max(bodyHeight / 2, bodyHeight - tailExtent)) : centerExtent),
  );

  const currentItem = clampedIndex >= 0 ? items[clampedIndex] : undefined;
  const currentResult = clampedIndex >= 0 ? results?.[clampedIndex] ?? null : null;
  const upperItems = clampedIndex > 0 ? items.slice(Math.max(0, clampedIndex - above), clampedIndex) : [];
  const lowerItems = clampedIndex >= 0 ? items.slice(clampedIndex + 1, clampedIndex + 1 + below) : [];
  const upperStartIndex = Math.max(0, clampedIndex - above);
  const lowerStartIndex = clampedIndex + 1;

  const indentPx = (item: MinimapItem) => (item.kind === "heading" ? Math.min(3, Math.max(0, item.level - topLevel)) * 10 : 0);

  return (
    <div
      ref={previewRef}
      style={{ top, right: rightOffset, width: width + 10, height }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
        }
      }}
      className="pointer-events-auto absolute z-20 pr-2.5 duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-1 motion-safe:transition-[top,height] motion-safe:ease-out"
    >
      <div
        role="dialog"
        aria-label={t("항목 미리보기")}
        data-testid="scroll-peek-popover"
        data-search-mode={search ? "true" : undefined}
        className={cn(
          "flex h-full flex-col overflow-hidden rounded-[12px] bg-card text-card-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)]",
          search ? "border border-border" : "border-0",
        )}
      >
        {search && (
          <ScrollPeekSearchBar
            search={search}
            index={clampedIndex}
            count={items.length}
            onEnter={() => {
              if (currentItem) onPick(currentItem);
            }}
          />
        )}

        <div
          className="relative min-h-0 flex-1 overflow-hidden"
          id={search ? `${search.panelId}-list` : undefined}
          role={search ? "listbox" : undefined}
          aria-label={search ? t("문서 미니맵") : undefined}
        >
          {currentItem ? (
            <div
              className="absolute inset-x-1.5 -translate-y-1/2 motion-safe:transition-[top,height] motion-safe:duration-200 motion-safe:ease-out"
              style={{ top: anchorTop, height: focusHeight }}
            >
              {/* 위쪽 주변 항목 (흐린 페이드 마스크) */}
              {above > 0 && (
                <div
                  className={cn(
                    "absolute inset-x-0 bottom-full overflow-hidden",
                    search
                      ? clampedIndex > above && "[mask-image:linear-gradient(to_bottom,transparent,var(--foreground)_3rem)]"
                      : "[mask-image:linear-gradient(to_bottom,transparent_-32%,var(--foreground)_80%,transparent_100%)]",
                  )}
                  style={{ height: above * rowPx }}
                >
                  <div className={cn("flex h-full flex-col justify-end", REEL_MOTION)}>
                    {upperItems.map((row, i) => {
                      const rowIndex = upperStartIndex + i;
                      const match = results?.[rowIndex]?.titleMatch ?? null;
                      return (
                        <button
                          key={row.pos}
                          type="button"
                          tabIndex={-1}
                          data-testid="minimap-item"
                          role={search ? "option" : undefined}
                          aria-selected={search ? false : undefined}
                          onClick={() => onPick(row)}
                          style={{ height: rowPx, paddingLeft: 12 + indentPx(row) }}
                          className="flex w-full shrink-0 cursor-pointer items-center rounded-md pr-3 text-left text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        >
                          <span className="truncate">{renderHighlighted(row.title, match)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 가운데 현재 호버/선택 항목: 진한 제목 + 바로 아래 본문 1~2줄 미리보기 */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="minimap-item"
                data-focused="true"
                role={search ? "option" : undefined}
                id={search ? `${search.panelId}-option-${clampedIndex}` : undefined}
                aria-selected={search ? true : undefined}
                onClick={() => onPick(currentItem)}
                className="absolute inset-0 flex size-full cursor-pointer items-center overflow-hidden rounded-md bg-accent/60 text-left text-foreground transition-colors hover:bg-accent"
              >
                <span
                  ref={focusMeasureRef}
                  style={{ paddingLeft: 12 + indentPx(currentItem) }}
                  className="flex w-full min-w-0 flex-col gap-1 py-2.5 pr-3"
                >
                  <span className="line-clamp-2 text-sm leading-snug font-medium text-foreground">
                    {renderHighlighted(currentItem.title, currentResult?.titleMatch ?? null)}
                  </span>
                  {(currentItem.preview || search) && (
                    <span className="flex items-end gap-2 text-xs text-muted-foreground">
                      {currentItem.preview ? (
                        <span data-testid="minimap-preview" className="line-clamp-2 min-w-0 flex-1">
                          {renderHighlighted(currentItem.preview, currentResult?.previewMatch ?? null)}
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1" />
                      )}
                      {search && search.positions.has(currentItem.pos) && (
                        <span dir="ltr" className="shrink-0 text-[10px] tabular-nums">
                          {search.positions.get(currentItem.pos)! + 1}/{search.positions.size}
                        </span>
                      )}
                    </span>
                  )}
                </span>
              </button>

              {/* 아래쪽 주변 항목 (흐린 페이드 마스크) */}
              {below > 0 && (
                <div
                  className={cn(
                    "absolute inset-x-0 top-full overflow-hidden",
                    search
                      ? items.length - clampedIndex - 1 > below &&
                        "[mask-image:linear-gradient(to_top,transparent,var(--foreground)_3rem)]"
                      : "[mask-image:linear-gradient(to_top,transparent_-32%,var(--foreground)_80%,transparent_100%)]",
                  )}
                  style={{ height: below * rowPx }}
                >
                  <div className={cn("flex h-full flex-col justify-start", REEL_MOTION)}>
                    {lowerItems.map((row, i) => {
                      const rowIndex = lowerStartIndex + i;
                      const match = results?.[rowIndex]?.titleMatch ?? null;
                      return (
                        <button
                          key={row.pos}
                          type="button"
                          tabIndex={-1}
                          data-testid="minimap-item"
                          role={search ? "option" : undefined}
                          aria-selected={search ? false : undefined}
                          onClick={() => onPick(row)}
                          style={{ height: rowPx, paddingLeft: 12 + indentPx(row) }}
                          className="flex w-full shrink-0 cursor-pointer items-center rounded-md pr-3 text-left text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        >
                          <span className="truncate">{renderHighlighted(row.title, match)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {t("일치하는 항목이 없어요")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
