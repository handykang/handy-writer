import type { Editor } from "@tiptap/core";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useOutlineStore } from "@/entities/note/model/use-outline-store";
import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import {
  computeTickRatios,
  computeVisibleWindow,
  filterMinimapItems,
  findActivePosByCursor,
  findActivePosInView,
  findNearestTickIndex,
  focusEditorItem,
  layoutTickPositions,
  listMinimapItems,
  tickWidthForItem,
  type MinimapItem,
} from "../lib/outline-items";

/** 우측 눈금 레일 너비(px). macOS 오버레이 스크롤바(0px)에서도 안정적인 호버 영역을 확보한다. */
const RAIL_WIDTH = 20;
/** macOS 오버레이 스크롤바 썸·오른쪽 패널 리사이즈 핸들(-left-px)과 겹치지 않게 우측에서 띄운다. */
const RAIL_RIGHT_INSET = 4;
/** 눈금과 팝오버 카드 사이 간격(px) */
const POPOVER_GAP = 8;
const POPOVER_MAX_WIDTH = 288;
const POPOVER_ESTIMATED_HEIGHT = 320;
/** 한 번에 팝오버에 보여 줄 최대 항목 수 (넘으면 위·아래 숨겨진 개수를 표시한다) */
const WINDOW_SIZE = 7;
/** 인접 눈금 최소 세로 간격(px) */
const TICK_MIN_GAP = 6;
/** 눈금 레일 ↔ 팝오버 사이를 마우스가 건널 때 닫히지 않게 두는 유예 시간(ms) */
const CLOSE_DELAY_MS = 180;

interface RailMetrics {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollerTop: number;
  scrollerBottom: number;
  scrollerWidth: number;
  findBarBottom: number;
}

export interface ScrollPeekProps {
  editor: Editor;
  noteName: string;
  columnRef: React.RefObject<HTMLDivElement | null>;
  isMain?: boolean;
  findOpen?: boolean;
}

const sameItems = (a: MinimapItem[], b: MinimapItem[]) =>
  a.length === b.length &&
  a.every(
    (item, i) =>
      item.pos === b[i]!.pos &&
      item.kind === b[i]!.kind &&
      item.level === b[i]!.level &&
      item.title === b[i]!.title &&
      item.preview === b[i]!.preview,
  );

const sameNumbers = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 0.5);

const sameMetrics = (a: RailMetrics | null, b: RailMetrics | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5 &&
    Math.abs(a.scrollerTop - b.scrollerTop) < 0.5 &&
    Math.abs(a.scrollerBottom - b.scrollerBottom) < 0.5 &&
    Math.abs(a.scrollerWidth - b.scrollerWidth) < 0.5 &&
    Math.abs(a.findBarBottom - b.findBarBottom) < 0.5);

/**
 * 글 칸 오른쪽 끝의 눈금 미니맵과 호버 미리보기·검색 팝오버.
 * 평소에는 헤딩(없으면 최상위 문단/블록) 위치에 계층별 길이의 눈금을 표시하고,
 * 마우스를 올리면 왼쪽으로 미리보기·필터 카드를 띄워 클릭으로 바로 이동한다.
 */
export function ScrollPeek({ editor, noteName, columnRef, isMain = true, findOpen = false }: ScrollPeekProps) {
  const t = useT();
  const [items, setItems] = useState<MinimapItem[]>(() => listMinimapItems(editor, noteName));
  const [activePos, setActivePos] = useState<number | null>(null);
  const [railMetrics, setRailMetrics] = useState<RailMetrics | null>(null);
  const [tickPositions, setTickPositions] = useState<number[]>([]);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState(0);
  const [windowStart, setWindowStart] = useState(0);
  const [anchorY, setAnchorY] = useState(0);
  const [popoverHeight, setPopoverHeight] = useState(POPOVER_ESTIMATED_HEIGHT);

  const railRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const noteNameRef = useRef(noteName);
  noteNameRef.current = noteName;
  const pointerInRailRef = useRef(false);
  const pointerInPopoverRef = useRef(false);
  const searchFocusedRef = useRef(false);
  searchFocusedRef.current = searchFocused;
  const queryRef = useRef(query);
  queryRef.current = query;
  const closeTimerRef = useRef<number | undefined>(undefined);
  const measureFrameRef = useRef<number | null>(null);
  const activeFrameRef = useRef<number | null>(null);
  const scrollFrameRef = useRef<number | null>(null);

  const cancelClose = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
  }, []);

  const closePopover = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
    pointerInPopoverRef.current = false;
    setOpen(false);
    setQuery("");
    setSearchFocused(false);
  }, []);

  const scheduleClose = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      if (pointerInRailRef.current || pointerInPopoverRef.current || searchFocusedRef.current || queryRef.current.trim() !== "") return;
      setOpen(false);
    }, CLOSE_DELAY_MS);
  }, []);

  const measureLayout = useCallback(() => {
    if (editor.isDestroyed) return;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]");
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) {
      setRailMetrics((prev) => (prev === null ? prev : null));
      return;
    }

    const scrollbarWidth = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
    const topInset = Math.min(48, Math.max(12, Math.round(rect.height * 0.08)));
    const bottomInset = Math.min(28, Math.max(12, Math.round(rect.height * 0.05)));
    const trackHeight = Math.max(24, rect.height - topInset - bottomInset);
    const findBar = scroller.parentElement?.querySelector<HTMLElement>('[role="search"]');
    const findBarBottom = findBar ? findBar.getBoundingClientRect().bottom : rect.top;

    const nextMetrics: RailMetrics = {
      left: rect.right - scrollbarWidth - RAIL_WIDTH - RAIL_RIGHT_INSET,
      top: rect.top + topInset,
      width: RAIL_WIDTH,
      height: trackHeight,
      scrollerTop: rect.top,
      scrollerBottom: rect.bottom,
      scrollerWidth: rect.width,
      findBarBottom,
    };
    setRailMetrics((prev) => (sameMetrics(prev, nextMetrics) ? prev : nextMetrics));

    const currentItems = itemsRef.current;
    if (currentItems.length === 0) {
      setTickPositions((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const ratios = computeTickRatios(editor, currentItems, scroller);
    const nextPositions = layoutTickPositions(ratios, trackHeight, TICK_MIN_GAP);
    setTickPositions((prev) => (sameNumbers(prev, nextPositions) ? prev : nextPositions));
  }, [columnRef, editor]);

  const scheduleMeasure = useCallback(() => {
    if (measureFrameRef.current !== null) window.cancelAnimationFrame(measureFrameRef.current);
    measureFrameRef.current = window.requestAnimationFrame(() => {
      measureFrameRef.current = null;
      measureLayout();
    });
  }, [measureLayout]);

  // 문서 변경(초기 setContent 포함)과 글 제목 변경에 맞춰 항목·눈금·활성 위치를 갱신한다.
  const refreshItems = useCallback(() => {
    if (editor.isDestroyed) return;
    const next = listMinimapItems(editor, noteNameRef.current);
    itemsRef.current = next;
    setItems((prev) => (sameItems(prev, next) ? prev : next));
    scheduleMeasure();
    if (activeFrameRef.current !== null) window.cancelAnimationFrame(activeFrameRef.current);
    activeFrameRef.current = window.requestAnimationFrame(() => {
      activeFrameRef.current = null;
      if (editor.isDestroyed) return;
      if (editor.isFocused) {
        setActivePos(findActivePosByCursor(editor, itemsRef.current));
        return;
      }
      const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
      setActivePos(findActivePosInView(editor, itemsRef.current, scroller));
    });
  }, [columnRef, editor, scheduleMeasure]);

  useEffect(() => {
    refreshItems();
  }, [noteName, refreshItems]);

  // FindBar가 열리거나 내부 "바꾸기" 토글로 높이가 달라져도 팝오버가 겹치지 않게 추적한다.
  useEffect(() => {
    scheduleMeasure();
    if (!findOpen) return;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]");
    const findBar = scroller?.parentElement?.querySelector<HTMLElement>('[role="search"]');
    if (!findBar) return;
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(findBar);
    return () => observer.disconnect();
  }, [columnRef, findOpen, scheduleMeasure]);

  useEffect(() => {
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]");
    if (!scroller) return;

    const onScroll = () => {
      if (scrollFrameRef.current !== null) return;
      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null;
        if (editor.isDestroyed) return;
        setActivePos(findActivePosInView(editor, itemsRef.current, scroller));
      });
    };

    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) refreshItems();
    };
    const onSelectionUpdate = () => {
      if (editor.isFocused) setActivePos(findActivePosByCursor(editor, itemsRef.current));
    };

    scroller.addEventListener("scroll", onScroll, { passive: true });
    editor.on("transaction", onTransaction);
    editor.on("create", refreshItems);
    editor.on("selectionUpdate", onSelectionUpdate);

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(scroller);
    if (columnRef.current) observer.observe(columnRef.current);
    window.addEventListener("resize", scheduleMeasure);
    scheduleMeasure();

    return () => {
      scroller.removeEventListener("scroll", onScroll);
      editor.off("transaction", onTransaction);
      editor.off("create", refreshItems);
      editor.off("selectionUpdate", onSelectionUpdate);
      observer.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      if (measureFrameRef.current !== null) window.cancelAnimationFrame(measureFrameRef.current);
      if (activeFrameRef.current !== null) window.cancelAnimationFrame(activeFrameRef.current);
      if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
      window.clearTimeout(closeTimerRef.current);
    };
  }, [columnRef, editor, refreshItems, scheduleMeasure]);

  // 팝오버가 열려 있을 때 바깥을 누르면 닫는다 (검색 입력 중에도 깔끔하게 닫히도록).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || railRef.current?.contains(target)) return;
      closePopover();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [closePopover, open]);

  // 팝오버 실제 높이를 재서 화면 아래로 잘리지 않게 맞춘다.
  useEffect(() => {
    if (!open || !popoverRef.current) return;
    const el = popoverRef.current;
    const updateHeight = () => {
      const h = el.offsetHeight;
      if (h > 0) setPopoverHeight((prev) => (Math.abs(prev - h) > 2 ? h : prev));
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);

  const filteredItems = useMemo(() => filterMinimapItems(items, query), [items, query]);
  const topLevel = useMemo(() => Math.min(...items.map((item) => item.level), 6), [items]);
  const effectiveActivePos = useMemo(() => {
    if (items.length === 0) return null;
    return items.some((item) => item.pos === activePos) ? activePos : items[0]!.pos;
  }, [activePos, items]);

  const clampedHoveredIndex = filteredItems.length === 0 ? -1 : Math.min(filteredItems.length - 1, Math.max(0, hoveredIndex));
  const maxStart = Math.max(0, filteredItems.length - WINDOW_SIZE);
  const effectiveWindowStart = Math.min(maxStart, Math.max(0, windowStart));
  const visibleEnd = Math.min(filteredItems.length, effectiveWindowStart + WINDOW_SIZE);
  const hiddenAbove = effectiveWindowStart;
  const hiddenBelow = filteredItems.length - visibleEnd;
  const visibleSlice = filteredItems.slice(effectiveWindowStart, visibleEnd);

  const hoveredItemPos = clampedHoveredIndex >= 0 ? filteredItems[clampedHoveredIndex]?.pos ?? null : null;

  const jumpToItem = useCallback(
    (item: MinimapItem | undefined) => {
      if (!item || editor.isDestroyed) return;
      const ok = focusEditorItem(editor, item.pos);
      if (!ok) return;
      setActivePos(item.pos);
      if (isMain && item.kind === "heading") {
        useOutlineStore.getState().setActivePos(item.pos);
      }
      closePopover();
    },
    [closePopover, editor, isMain],
  );

  const hoverRailAt = useCallback(
    (clientY: number) => {
      if (!railMetrics || tickPositions.length === 0) return;
      const localY = clientY - railMetrics.top;
      const nearest = findNearestTickIndex(tickPositions, localY);
      if (nearest < 0) return;
      cancelClose();
      setOpen(true);
      if (queryRef.current.trim() === "") {
        setHoveredIndex(nearest);
        const win = computeVisibleWindow(itemsRef.current.length, nearest, WINDOW_SIZE);
        setWindowStart(win.start);
      }
      setAnchorY(railMetrics.top + (tickPositions[nearest] ?? localY));
    },
    [cancelClose, railMetrics, tickPositions],
  );

  const shiftWindow = useCallback(
    (delta: number) => {
      const next = Math.min(maxStart, Math.max(0, effectiveWindowStart + delta));
      setWindowStart(next);
      setHoveredIndex((current) => {
        if (current < next) return next;
        if (current >= next + WINDOW_SIZE) return Math.min(filteredItems.length - 1, next + WINDOW_SIZE - 1);
        return current;
      });
    },
    [effectiveWindowStart, filteredItems.length, maxStart],
  );

  // 긴 목록에서 팝오버 위 휠 스크롤은 에디터 대신 팝오버 구간만 옮긴다 (native non-passive 리스너).
  const shiftWindowRef = useRef(shiftWindow);
  shiftWindowRef.current = shiftWindow;
  const filteredLenRef = useRef(filteredItems.length);
  filteredLenRef.current = filteredItems.length;
  useEffect(() => {
    if (!open || !popoverRef.current) return;
    const el = popoverRef.current;
    const onWheel = (event: WheelEvent) => {
      if (filteredLenRef.current <= WINDOW_SIZE) return;
      event.preventDefault();
      event.stopPropagation();
      shiftWindowRef.current(event.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [open]);

  const onSearchChange = (value: string) => {
    setQuery(value);
    setWindowStart(0);
    setHoveredIndex(0);
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePopover();
      editor.commands.focus();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filteredItems.length === 0) return;
      const next = Math.min(filteredItems.length - 1, clampedHoveredIndex + 1);
      setHoveredIndex(next);
      if (next >= effectiveWindowStart + WINDOW_SIZE) {
        setWindowStart(next - WINDOW_SIZE + 1);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filteredItems.length === 0) return;
      const next = Math.max(0, clampedHoveredIndex - 1);
      setHoveredIndex(next);
      if (next < effectiveWindowStart) {
        setWindowStart(next);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (clampedHoveredIndex >= 0) jumpToItem(filteredItems[clampedHoveredIndex]);
    }
  };

  const onRailWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]");
    if (!scroller) return;
    scroller.scrollBy({ top: event.deltaY });
  };

  const openFromKeyboard = () => {
    if (!railMetrics || items.length === 0) return;
    const activeIdx = Math.max(0, items.findIndex((item) => item.pos === effectiveActivePos));
    cancelClose();
    setOpen(true);
    setHoveredIndex(activeIdx);
    setWindowStart(computeVisibleWindow(items.length, activeIdx, WINDOW_SIZE).start);
    setAnchorY(railMetrics.top + (tickPositions[activeIdx] ?? railMetrics.height / 2));
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  if (!railMetrics || items.length === 0) return null;

  const popoverWidth = Math.min(POPOVER_MAX_WIDTH, Math.max(200, railMetrics.scrollerWidth - RAIL_WIDTH - 24));
  const minPopoverTop = Math.max(railMetrics.scrollerTop + 8, railMetrics.findBarBottom + 8);
  const maxPopoverTop = Math.max(minPopoverTop, Math.min(window.innerHeight - 12, railMetrics.scrollerBottom - 8) - popoverHeight);
  const popoverTop = Math.min(maxPopoverTop, Math.max(minPopoverTop, anchorY - popoverHeight / 2));

  return createPortal(
    <>
      {/* 우측 세로 눈금 미니맵 레일 */}
      <div
        ref={railRef}
        role="navigation"
        tabIndex={0}
        aria-label={t("문서 미니맵")}
        data-testid="scroll-rail"
        data-minimap-mode={items[0]?.kind}
        style={{
          left: railMetrics.left,
          top: railMetrics.top,
          width: railMetrics.width,
          height: railMetrics.height,
        }}
        onPointerEnter={(event) => {
          pointerInRailRef.current = true;
          hoverRailAt(event.clientY);
        }}
        onPointerMove={(event) => {
          pointerInRailRef.current = true;
          hoverRailAt(event.clientY);
        }}
        onPointerLeave={() => {
          pointerInRailRef.current = false;
          scheduleClose();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFromKeyboard();
          }
        }}
        onClick={(event) => {
          const nearest = findNearestTickIndex(tickPositions, event.clientY - railMetrics.top);
          if (nearest >= 0) jumpToItem(items[nearest]);
        }}
        onWheel={onRailWheel}
        className="fixed z-20 cursor-pointer rounded-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        {items.map((item, index) => {
          const y = tickPositions[index] ?? 0;
          const isActive = item.pos === effectiveActivePos;
          const isHovered = open && item.pos === hoveredItemPos;
          const state = isActive ? "active" : isHovered ? "hovered" : "idle";
          const width = tickWidthForItem(item, topLevel, state);
          const depth = item.kind === "heading" ? Math.max(0, item.level - topLevel) : 0;

          return (
            <span
              key={item.pos}
              data-testid="minimap-tick"
              data-level={item.level}
              data-active={isActive ? "true" : undefined}
              data-hovered={isHovered ? "true" : undefined}
              style={{
                top: y,
                width,
                height: isActive ? 3 : isHovered ? 2.5 : 2,
              }}
              className={cn(
                "pointer-events-none absolute right-1.5 -translate-y-1/2 rounded-full transition-[width,height,background-color] duration-150 ease-out",
                isActive
                  ? "bg-foreground"
                  : isHovered
                    ? "bg-foreground/75"
                    : depth === 0
                      ? "bg-foreground/45"
                      : depth === 1
                        ? "bg-foreground/34"
                        : "bg-foreground/26",
              )}
            />
          );
        })}
      </div>

      {/* 호버 미리보기 & 빠른 필터 검색 팝오버 (우측 pr-2 투명 브리지로 눈금↔팝오버 이동 시 닫힘 방지) */}
      {open && (
        <div
          ref={popoverRef}
          style={{ top: popoverTop, right: window.innerWidth - railMetrics.left, width: popoverWidth + POPOVER_GAP }}
          onPointerEnter={() => {
            pointerInPopoverRef.current = true;
            cancelClose();
          }}
          onPointerLeave={() => {
            pointerInPopoverRef.current = false;
            scheduleClose();
          }}
          className="fixed z-40 pr-2"
        >
        <div
          role="dialog"
          aria-label={t("항목 미리보기")}
          data-testid="scroll-peek-popover"
          className="overflow-hidden rounded-xl border bg-card/95 text-card-foreground shadow-xl backdrop-blur-md"
        >
          {/* 상단 돋보기 빠른 필터 바 */}
          <div className="flex items-center gap-1.5 border-b px-2.5 py-2">
            <button
              type="button"
              tabIndex={-1}
              aria-label={t("항목 필터")}
              onClick={() => searchInputRef.current?.focus()}
              className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
            >
              <Search className="size-3.5" />
            </button>
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => onSearchChange(event.target.value)}
              onFocus={() => {
                cancelClose();
                setSearchFocused(true);
              }}
              onBlur={() => {
                setSearchFocused(false);
                scheduleClose();
              }}
              onKeyDown={onSearchKeyDown}
              placeholder={t("항목 찾기…")}
              aria-label={t("항목 필터")}
              data-testid="minimap-search-input"
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
            />
            {query ? (
              <button
                type="button"
                aria-label={t("검색어 지우기")}
                onClick={() => {
                  onSearchChange("");
                  searchInputRef.current?.focus();
                }}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {filteredItems.length === 0 ? "0" : `${clampedHoveredIndex + 1}/${filteredItems.length}`}
            </span>
          </div>

          {/* 항목 목록 + 위/아래 숨겨진 개수 + 호버/활성 미리보기 */}
          <div className="p-1.5">
            {hiddenAbove > 0 && (
              <button
                type="button"
                data-testid="minimap-more-above"
                onClick={() => shiftWindow(-3)}
                className="mb-0.5 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground tabular-nums"
              >
                <ChevronUp className="size-3" />
                {t("위에 {count}개 더", { count: hiddenAbove })}
              </button>
            )}

            {filteredItems.length === 0 ? (
              <div className="px-2.5 py-6 text-center text-xs text-muted-foreground">{t("일치하는 항목이 없어요")}</div>
            ) : (
              <ol className="space-y-0.5">
                {visibleSlice.map((item, offset) => {
                  const index = effectiveWindowStart + offset;
                  const isActive = item.pos === effectiveActivePos;
                  const isFocused = index === clampedHoveredIndex;
                  const depth = item.kind === "heading" ? Math.min(3, Math.max(0, item.level - topLevel)) : 0;

                  return (
                    <li key={item.pos}>
                      <button
                        type="button"
                        data-testid="minimap-item"
                        data-active={isActive ? "true" : undefined}
                        data-focused={isFocused ? "true" : undefined}
                        aria-current={isActive ? "location" : undefined}
                        onPointerEnter={() => setHoveredIndex(index)}
                        onClick={() => jumpToItem(item)}
                        style={{ paddingLeft: `${0.625 + depth * 0.625}rem` }}
                        className={cn(
                          "group/item relative block w-full rounded-lg py-1.5 pr-2.5 text-left transition-colors duration-100",
                          isFocused
                            ? "bg-accent/85 text-foreground"
                            : "text-muted-foreground/75 hover:bg-accent/50 hover:text-foreground",
                        )}
                      >
                        {isActive && (
                          <span
                            aria-hidden
                            className="absolute top-2 bottom-2 left-1 w-0.5 rounded-full bg-foreground"
                          />
                        )}
                        <div
                          className={cn(
                            "text-xs leading-snug",
                            isFocused
                              ? item.preview
                                ? "truncate font-semibold text-foreground"
                                : "line-clamp-2 font-semibold text-foreground"
                              : "truncate",
                            !isFocused && isActive && "font-medium text-foreground/80",
                          )}
                        >
                          {item.title}
                        </div>
                        {isFocused && item.preview && (
                          <p
                            data-testid="minimap-preview"
                            className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground"
                          >
                            {item.preview}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            {hiddenBelow > 0 && (
              <button
                type="button"
                data-testid="minimap-more-below"
                onClick={() => shiftWindow(3)}
                className="mt-0.5 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground tabular-nums"
              >
                <ChevronDown className="size-3" />
                {t("아래에 {count}개 더", { count: hiddenBelow })}
              </button>
            )}
          </div>
        </div>
        </div>
      )}
    </>,
    document.body,
  );
}
