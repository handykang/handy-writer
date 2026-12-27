import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useOutlineStore } from "@/entities/note/model/use-outline-store";
import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import {
  filterMinimapItems,
  findActivePosByCursor,
  findActivePosInView,
  focusEditorItem,
  listMinimapItems,
  RAIL_MAX_TICKS,
  railTickCapacity,
  railWheelHeight,
  railWheelSteps,
  railWheelY,
  selectRailTicks,
  tickWidthForItem,
  type MinimapItem,
} from "../lib/outline-items";
import { railSearchCenterTop, ScrollPeekPreview } from "./scroll-peek-preview";
import { ScrollPeekControls, ScrollPeekWheel } from "./scroll-peek-wheel";

/** 눈금 레일 너비(px): Orca w-6(24px) */
const RAIL_WIDTH = 24;
/** 스크롤러 우측 끝에서 눈금 레일까지 여백(px): Orca right-2.5(10px) — macOS 오버레이 스크롤바·RightPanel 핸들 비간섭 */
const RAIL_RIGHT_INSET = 10;
/** 눈금↔미리보기 이동 시 순간 이탈로 닫히지 않게 두는 짧은 유예(ms) */
const CLOSE_DELAY_MS = 140;
/** 눈금 바 위를 빠르게 스칠 때 오작동을 막되 반응성을 유지하는 호버 지연(ms) */
const HOVER_OPEN_DELAY_MS = 80;

interface PaneBox {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollbarWidth: number;
  findBarBottom: number;
}

interface PreviewTarget {
  pos: number;
  slot: number;
  /** 열린 시점의 슬롯 스냅샷을 유지해 포인터 아래 눈금이 갑자기 바뀌지 않게 한다. */
  ticks: readonly (number | undefined)[];
  travel: number | null;
}

interface SearchState {
  openerPos: number;
  query: string;
  selectedPos: number;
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

const sameBox = (a: PaneBox | null, b: PaneBox | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5 &&
    Math.abs(a.scrollbarWidth - b.scrollbarWidth) < 0.5 &&
    Math.abs(a.findBarBottom - b.findBarBottom) < 0.5);

/**
 * Orca NativeChatMessageRail 기반 우측 눈금 미니맵 + 호버 미리보기·검색 팝오버.
 * 우측 중앙에 촘촘한 원통형 눈금 스택(11px 간격)을 표시하고, 호버 시 위/아래 개수·돋보기와
 * 왼쪽 플로팅 미리보기 카드를 띄우며, 돋보기 클릭 시 검색 필터 모드로 전환한다.
 */
export function ScrollPeek({ editor, noteName, columnRef, isMain = true, findOpen = false }: ScrollPeekProps) {
  const t = useT();
  const panelId = useId();

  const [items, setItems] = useState<MinimapItem[]>(() => listMinimapItems(editor, noteName));
  const [activePos, setActivePos] = useState<number | null>(null);
  const [focusPos, setFocusPos] = useState<number | null>(null);
  const [paneBox, setPaneBox] = useState<PaneBox | null>(null);
  const [maxTicks, setMaxTicks] = useState(RAIL_MAX_TICKS);

  const [target, setTarget] = useState<PreviewTarget | null>(null);
  const [search, setSearch] = useState<SearchState | null>(null);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const marksRef = useRef<HTMLDivElement | null>(null);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const noteNameRef = useRef(noteName);
  noteNameRef.current = noteName;

  const pointerInRailRef = useRef(false);
  const pointerInPreviewRef = useRef(false);
  const hoverTimerRef = useRef<number | undefined>(undefined);
  const pendingHoverPosRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const measureFrameRef = useRef<number | null>(null);
  const activeFrameRef = useRef<number | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const wheelRef = useRef({ position: 0, direction: 0, timer: 0 });

  const cancelHover = useCallback(() => {
    window.clearTimeout(hoverTimerRef.current);
    pendingHoverPosRef.current = null;
  }, []);

  const cancelClose = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
  }, []);

  const resetWheel = useCallback(() => {
    window.clearTimeout(wheelRef.current.timer);
    wheelRef.current.direction = 0;
    marksRef.current?.style.removeProperty("--rail-fraction");
  }, []);

  const closePreview = useCallback(() => {
    cancelHover();
    cancelClose();
    resetWheel();
    pointerInPreviewRef.current = false;
    setTarget(null);
  }, [cancelClose, cancelHover, resetWheel]);

  const endSearch = useCallback(() => {
    cancelHover();
    cancelClose();
    resetWheel();
    pointerInPreviewRef.current = false;
    setSearch(null);
    setTarget(null);
  }, [cancelClose, cancelHover, resetWheel]);

  const scheduleClose = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      if (pointerInRailRef.current || pointerInPreviewRef.current) return;
      closePreview();
    }, CLOSE_DELAY_MS);
  }, [closePreview]);

  const measureLayout = useCallback(() => {
    if (editor.isDestroyed) return;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]");
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (rect.width < 160 || rect.height < 120) {
      setPaneBox((prev) => (prev === null ? prev : null));
      return;
    }
    const scrollbarWidth = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
    const findBar = scroller.parentElement?.querySelector<HTMLElement>('[role="search"]');
    const findBarBottom = findBar ? findBar.getBoundingClientRect().bottom : rect.top;

    const nextBox: PaneBox = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      scrollbarWidth,
      findBarBottom,
    };
    setPaneBox((prev) => (sameBox(prev, nextBox) ? prev : nextBox));
    setMaxTicks(railTickCapacity(rect.height));
  }, [columnRef, editor]);

  const scheduleMeasure = useCallback(() => {
    if (measureFrameRef.current !== null) window.cancelAnimationFrame(measureFrameRef.current);
    measureFrameRef.current = window.requestAnimationFrame(() => {
      measureFrameRef.current = null;
      measureLayout();
    });
  }, [measureLayout]);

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

  // FindBar 열림/바꾸기 확장 시 높이를 실시간 추적한다.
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
      window.clearTimeout(hoverTimerRef.current);
      window.clearTimeout(closeTimerRef.current);
      window.clearTimeout(wheelRef.current.timer);
    };
  }, [columnRef, editor, refreshItems, scheduleMeasure]);

  const positions = useMemo(() => new Map(items.map((item, idx) => [item.pos, idx])), [items]);
  const topLevel = useMemo(() => Math.min(...items.map((item) => item.level), 6), [items]);
  const effectiveActivePos = useMemo(() => {
    if (items.length === 0) return null;
    return positions.has(activePos ?? -1) ? activePos : items[0]!.pos;
  }, [activePos, items, positions]);

  const openerPos = search?.openerPos ?? null;
  const trimmedQuery = search?.query.trim() ?? "";
  const matches = useMemo(
    () => (trimmedQuery ? filterMinimapItems(items, trimmedQuery) : null),
    [items, trimmedQuery],
  );
  const results = useMemo(() => matches?.map(({ item }) => item) ?? items, [items, matches]);

  const resultIndex = useMemo(() => {
    if (!search || results.length === 0) return -1;
    const from = positions.get(search.selectedPos) ?? 0;
    if (!matches) return from;
    const next = results.findIndex((item) => (positions.get(item.pos) ?? 0) >= from);
    return next === -1 ? results.length - 1 : next;
  }, [matches, positions, results, search]);
  const resultPos = resultIndex >= 0 ? results[resultIndex]?.pos ?? null : null;

  const overview = useMemo(
    () =>
      selectRailTicks(
        results,
        openerPos !== null ? [resultPos, openerPos] : [effectiveActivePos, focusPos],
        maxTicks,
      ),
    [effectiveActivePos, focusPos, maxTicks, openerPos, resultPos, results],
  );

  const targetIndex = target ? positions.get(target.pos) : undefined;
  const slots: readonly (MinimapItem | undefined)[] =
    target && target.ticks.length <= maxTicks
      ? target.ticks.map((pos) => (pos === undefined ? undefined : items[positions.get(pos) ?? -1]))
      : overview;

  const open = !search && target !== null && targetIndex !== undefined && target.slot < slots.length;
  const ticks: readonly (MinimapItem | undefined)[] = !open
    ? overview
    : target.travel === null
      ? slots
      : slots.map((_, slot) => items[targetIndex + slot - target.slot]);

  const expanded = open || search !== null;
  const litPos = open ? target.pos : (resultPos ?? openerPos ?? effectiveActivePos);
  const previewIndex = search ? resultIndex : (targetIndex ?? -1);
  const searchAnchorPos = target?.pos ?? effectiveActivePos ?? items.at(-1)?.pos ?? null;

  // 검색을 연 항목이 문서 편집으로 사라지면 검색을 닫는다.
  useEffect(() => {
    if (openerPos !== null && !positions.has(openerPos)) {
      endSearch();
    }
  }, [endSearch, openerPos, positions]);

  // 검색 모드에서 바깥을 클릭하면 닫는다.
  useEffect(() => {
    if (!search) return;
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (!node) return;
      if (previewRef.current?.contains(node) || railRef.current?.contains(node)) return;
      endSearch();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [endSearch, search]);

  const showTarget = useCallback(
    (item: MinimapItem, slot: number, travel: number | null) => {
      cancelHover();
      cancelClose();
      if (search) return;
      setTarget({ pos: item.pos, slot, ticks: ticks.map((tick) => tick?.pos), travel });
    },
    [cancelClose, cancelHover, search, ticks],
  );

  const move = useCallback(
    (next: number) => {
      const clamped = Math.min(results.length - 1, Math.max(0, next));
      const item = results[clamped];
      if (!item) return;
      if (search) {
        setSearch((current) => (current ? { ...current, selectedPos: item.pos } : null));
      } else if (open && target && targetIndex !== undefined) {
        showTarget(item, target.slot, (target.travel ?? 0) + clamped - targetIndex);
      }
    },
    [open, results, search, showTarget, target, targetIndex],
  );

  const stepTo = useCallback(
    (next: number) => {
      resetWheel();
      move(next);
    },
    [move, resetWheel],
  );

  const pick = useCallback(
    (item: MinimapItem) => {
      if (editor.isDestroyed) return;
      const ok = focusEditorItem(editor, item.pos);
      if (ok) {
        setActivePos(item.pos);
        if (isMain && item.kind === "heading") {
          useOutlineStore.getState().setActivePos(item.pos);
        }
      }
      if (search) endSearch();
      else closePreview();
    },
    [closePreview, editor, endSearch, isMain, search],
  );

  const startSearch = useCallback(
    (pos: number) => {
      cancelHover();
      cancelClose();
      resetWheel();
      setSearch({ openerPos: pos, query: "", selectedPos: pos });
    },
    [cancelClose, cancelHover, resetWheel],
  );

  // 눈금이나 열린 미리보기 위에서의 휠 스크롤을 네이티브 non-passive 리스너로 받아 항목을 부드럽게 넘긴다.
  const browseStateRef = useRef({
    expanded,
    open,
    previewIndex,
    count: results.length,
    pageSize: ticks.length,
    move,
  });
  browseStateRef.current = {
    expanded,
    open,
    previewIndex,
    count: results.length,
    pageSize: ticks.length,
    move,
  };

  useEffect(() => {
    if (!expanded) return;
    const targets = [railRef.current, previewRef.current].filter(Boolean) as HTMLElement[];
    const onWheel = (event: WheelEvent) => {
      const state = browseStateRef.current;
      if (event.ctrlKey || !event.deltaY || state.previewIndex < 0 || state.count <= 1) return;
      event.preventDefault();
      event.stopPropagation();
      cancelHover();
      const input = wheelRef.current;
      window.clearTimeout(input.timer);
      const steps = railWheelSteps(event, Math.max(1, state.pageSize));
      const direction = Math.sign(steps);
      const start = input.direction !== direction;
      const distance = start && Math.abs(steps) < 1 ? direction : steps;
      const previous = start ? state.previewIndex : input.position;
      input.direction = direction;
      input.position = Math.max(0, Math.min(state.count - 1, previous + distance));
      const next = Math.round(input.position);
      if (state.open) {
        marksRef.current?.style.setProperty("--rail-fraction", String(input.position - next));
      }
      input.timer = window.setTimeout(resetWheel, 140);
      if (next !== Math.round(previous)) {
        state.move(next);
      }
    };
    for (const el of targets) el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      for (const el of targets) el.removeEventListener("wheel", onWheel);
    };
  }, [cancelHover, expanded, resetWheel, search]);

  if (!paneBox || items.length === 0) return null;

  const railRight = paneBox.scrollbarWidth + RAIL_RIGHT_INSET;
  const previewRightOffset = railRight + RAIL_WIDTH;
  const minTop = Math.max(8, paneBox.findBarBottom - paneBox.top + 8);
  const tabPos =
    openerPos ??
    [focusPos, effectiveActivePos].find((pos) => pos !== null && ticks.some((item) => item?.pos === pos)) ??
    (open ? target.pos : ticks.find(Boolean)?.pos ?? null);

  const previewOffset =
    target && !search && slots.length > 0
      ? railWheelY(target.slot + 0.5, slots.length) - railWheelHeight(slots.length) / 2
      : 0;

  return createPortal(
    <div
      ref={overlayRef}
      style={{
        left: paneBox.left,
        top: paneBox.top,
        width: paneBox.width,
        height: paneBox.height,
      }}
      className="pointer-events-none fixed z-20"
    >
      {/* Orca 스타일 우측 중앙 컴팩트 눈금 스택 */}
      <div
        ref={railRef}
        role="toolbar"
        aria-label={t("문서 미니맵")}
        aria-orientation="vertical"
        data-testid="scroll-rail"
        data-minimap-mode={items[0]?.kind}
        style={{
          right: railRight,
          top: search ? railSearchCenterTop(paneBox.height, items.length, results.length, minTop) : "50%",
        }}
        onPointerEnter={() => {
          pointerInRailRef.current = true;
          cancelClose();
        }}
        onPointerLeave={() => {
          pointerInRailRef.current = false;
          cancelHover();
          if (!search) scheduleClose();
        }}
        onPointerDown={cancelHover}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !search) {
            setFocusPos(null);
            closePreview();
          }
        }}
        onKeyDown={(event) => {
          if (event.defaultPrevented || tabPos === null) return;
          if (event.key === "Escape") {
            cancelHover();
            if (open) {
              event.preventDefault();
              event.stopPropagation();
              closePreview();
            }
            return;
          }
          if (event.altKey && event.key === "ArrowDown" && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
            startSearch(tabPos);
            return;
          }
          if (open && targetIndex !== undefined && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            event.stopPropagation();
            stepTo(targetIndex + (event.key === "ArrowDown" ? 1 : -1));
          }
        }}
        className={cn(
          "pointer-events-auto absolute z-30 flex w-6 -translate-y-1/2 flex-col select-none",
          search && "motion-safe:transition-[top] motion-safe:duration-200 motion-safe:ease-out",
        )}
      >
        {previewIndex >= 0 && (
          <ScrollPeekControls
            open={expanded}
            index={previewIndex}
            total={results.length}
            onSearch={!search && target && searchAnchorPos !== null ? () => startSearch(searchAnchorPos) : undefined}
          />
        )}

        {ticks.map((item, slot) => {
          const height = railWheelY(slot + 1, ticks.length) - railWheelY(slot, ticks.length);
          if (!item) return <div key={`gap-${slot}`} style={{ height }} />;

          const isLit = item.pos === litPos;
          const isActive = item.pos === effectiveActivePos;
          const isTabStop = item.pos === tabPos;
          const tickWidth = tickWidthForItem(
            item,
            topLevel,
            isLit ? (expanded ? "selected" : "active") : expanded ? "expanded" : "idle",
          );

          return (
            <button
              key={item.pos}
              type="button"
              tabIndex={isTabStop ? 0 : -1}
              data-testid="minimap-tick"
              data-level={item.level}
              data-active={isActive ? "true" : undefined}
              data-hovered={expanded && isLit ? "true" : undefined}
              aria-label={item.title}
              aria-current={isActive ? "true" : undefined}
              onPointerEnter={(event) => {
                if (search || event.pointerType === "touch") return;
                cancelClose();
                if (open) {
                  resetWheel();
                  showTarget(item, slot, target?.travel ?? null);
                  return;
                }
                if (pendingHoverPosRef.current === item.pos) return;
                cancelHover();
                pendingHoverPosRef.current = item.pos;
                hoverTimerRef.current = window.setTimeout(() => {
                  pendingHoverPosRef.current = null;
                  showTarget(item, slot, null);
                }, HOVER_OPEN_DELAY_MS);
              }}
              onPointerMove={(event) => {
                if (search || event.pointerType === "touch") return;
                if (open && target?.pos !== item.pos) {
                  resetWheel();
                  showTarget(item, slot, target?.travel ?? null);
                }
              }}
              onMouseDown={(event) => event.preventDefault()}
              onFocus={(event) => {
                setFocusPos(item.pos);
                if (event.currentTarget.matches(":focus-visible") && !search) {
                  showTarget(item, slot, null);
                }
              }}
              onClick={() => pick(item)}
              style={{ height }}
              className="flex w-full shrink-0 cursor-pointer items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span
                aria-hidden
                style={{
                  width: tickWidth,
                  height: isLit ? (expanded ? 2.5 : 2.5) : 2,
                }}
                className={cn(
                  "rounded-full bg-foreground transition-[width,opacity] duration-150 ease-out motion-reduce:transition-none",
                  !isLit ? "opacity-0" : expanded ? "opacity-100" : "opacity-80",
                  open && target?.travel !== null && "transition-none",
                )}
              />
            </button>
          );
        })}

        <ScrollPeekWheel
          marksRef={marksRef}
          expanded={expanded}
          selectedPos={litPos}
          topLevel={topLevel}
          ticks={ticks}
          travel={target?.travel ?? 0}
        />
      </div>

      {/* Orca 스타일 왼쪽 플로팅 미리보기 / 검색 카드 */}
      {expanded && (
        <ScrollPeekPreview
          previewRef={previewRef}
          items={results}
          results={matches}
          topLevel={topLevel}
          index={previewIndex}
          offset={previewOffset}
          open={expanded}
          paneHeight={paneBox.height}
          paneWidth={paneBox.width}
          rightOffset={previewRightOffset}
          minTop={minTop}
          onPick={pick}
          onPointerEnter={() => {
            pointerInPreviewRef.current = true;
            cancelClose();
          }}
          onPointerLeave={() => {
            pointerInPreviewRef.current = false;
            if (!search) scheduleClose();
          }}
          search={
            search && {
              panelId,
              query: search.query,
              positions,
              onQuery: (query) => {
                resetWheel();
                setSearch((current) => (current ? { ...current, query, selectedPos: current.openerPos } : null));
              },
              onMove: stepTo,
              onClose: () => {
                endSearch();
                editor.commands.focus();
              },
              onFocusLeave: endSearch,
            }
          }
        />
      )}
    </div>,
    document.body,
  );
}
