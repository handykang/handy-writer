import type { Editor } from "@tiptap/react";
import { useEffect, useRef } from "react";

import {
  LAMP_CARET_ABOVE_RAIL_PX,
  LAMP_RAIL_BOTTOM_RATIO,
  clampCarriageX,
  computeCarriageMotion,
  computeRailScrollDelta,
  resolveCaretViewportX,
} from "../lib/typewriter-lamp";

const SCROLL_SETTLE_MS = 160;
const SCROLL_SNAP_EPSILON_PX = 1.5;

function readDomSelectionRect(): DOMRect | null {
  if (typeof window === "undefined") return null;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 ? rect : null;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

interface UseTypewriterLampOptions {
  editor: Editor | null;
  enabled: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
  columnRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * 타자기 조명 모드의 커서 X좌표 추적과 레일 위 줄 고정 스크롤을 관리한다.
 * 타이핑 중 리액트 리렌더나 ProseMirror DOM 변경 없이 CSS 변수(--lamp-x)만 갱신해 IME를 깨뜨리지 않는다.
 */
export function useTypewriterLamp({ editor, enabled, rootRef, columnRef }: UseTypewriterLampOptions) {
  const lastXRef = useRef<number | null>(null);
  const userScrolledAwayRef = useRef(false);
  const composingRef = useRef(false);
  const scrollAnimRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || !editor || editor.isDestroyed) {
      lastXRef.current = null;
      userScrolledAwayRef.current = false;
      composingRef.current = false;
      if (scrollAnimRef.current !== null) {
        window.cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }
      return;
    }

    const root = rootRef.current;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
    if (!root) return;

    const cancelScrollAnim = () => {
      if (scrollAnimRef.current !== null) {
        window.cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }
    };

    const alignScroll = (instant: boolean) => {
      if (!scroller || editor.isDestroyed || userScrolledAwayRef.current) return;
      let caretBottom: number;
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.from);
        if (!Number.isFinite(coords.bottom) || (coords.top === 0 && coords.bottom === 0)) return;
        caretBottom = coords.bottom;
      } catch {
        return;
      }
      const box = scroller.getBoundingClientRect();
      const delta = computeRailScrollDelta(caretBottom, box.top, box.height, {
        railBottomRatio: LAMP_RAIL_BOTTOM_RATIO,
        caretAboveRailPx: LAMP_CARET_ABOVE_RAIL_PX,
      });
      if (Math.abs(delta) <= SCROLL_SNAP_EPSILON_PX) return;
      const target = Math.max(0, scroller.scrollTop + delta);
      cancelScrollAnim();
      if (instant || prefersReducedMotion()) {
        scroller.scrollTop = target;
        return;
      }
      const start = scroller.scrollTop;
      const distance = target - start;
      const startedAt = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startedAt) / SCROLL_SETTLE_MS);
        const eased = 1 - (1 - t) ** 3;
        scroller.scrollTop = start + distance * eased;
        scrollAnimRef.current = t < 1 ? window.requestAnimationFrame(step) : null;
      };
      scrollAnimRef.current = window.requestAnimationFrame(step);
    };

    const updateLampX = (forceInstant = false) => {
      if (editor.isDestroyed) return;
      const rootRect = root.getBoundingClientRect();
      if (rootRect.width <= 0) return;

      const rawX = resolveCaretViewportX(editor.view, rootRect.left, {
        isComposing: composingRef.current,
        fallbackX: lastXRef.current,
        domSelectionRect: composingRef.current ? readDomSelectionRect() : null,
      });
      const fallbackCenter = rootRect.width * 0.5;
      const nextX = clampCarriageX(rawX ?? fallbackCenter, rootRect.width);
      const motion = forceInstant ? "instant" : computeCarriageMotion(lastXRef.current, nextX, prefersReducedMotion());

      root.dataset.lampMotion = motion;
      root.style.setProperty("--lamp-x", `${nextX}px`);
      lastXRef.current = nextX;
    };

    let lampFrame = 0;
    let pendingScroll: { run: boolean; instant: boolean } = { run: false, instant: false };

    const schedule = ({ scroll = false, instant = false } = {}) => {
      if (scroll) {
        pendingScroll.run = true;
        pendingScroll.instant = pendingScroll.instant || instant;
      }
      if (lampFrame) return;
      lampFrame = window.requestAnimationFrame(() => {
        lampFrame = 0;
        const doScroll = pendingScroll.run;
        const isInstant = pendingScroll.instant;
        pendingScroll = { run: false, instant: false };
        if (doScroll) alignScroll(isInstant);
        updateLampX(isInstant && lastXRef.current === null);
      });
    };

    // 사용자가 휠로 과거 문단을 직접 읽어 올라갈 때는 강제로 끌어내리지 않는다.
    const onWheel = () => {
      userScrolledAwayRef.current = true;
      cancelScrollAnim();
    };

    const onTransaction = ({
      transaction,
    }: {
      transaction: { docChanged: boolean; selectionSet: boolean; getMeta: (key: string) => unknown };
    }) => {
      if (!transaction.docChanged && !transaction.selectionSet) return;
      const isPointer = Boolean(transaction.getMeta("pointer"));
      if (!isPointer) {
        userScrolledAwayRef.current = false;
        schedule({ scroll: true });
      } else {
        schedule({ scroll: false });
      }
    };

    const onSelectionOrUpdate = () => schedule({ scroll: false });
    const onCompositionStart = () => {
      composingRef.current = true;
      userScrolledAwayRef.current = false;
      schedule({ scroll: true });
    };
    const onCompositionUpdate = () => schedule({ scroll: false });
    const onCompositionEnd = () => {
      composingRef.current = false;
      schedule({ scroll: true });
    };
    const onResize = () => schedule({ scroll: false, instant: true });

    const dom = editor.view.dom;
    editor.on("transaction", onTransaction);
    editor.on("selectionUpdate", onSelectionOrUpdate);
    editor.on("focus", onSelectionOrUpdate);
    dom.addEventListener("compositionstart", onCompositionStart);
    dom.addEventListener("compositionupdate", onCompositionUpdate);
    dom.addEventListener("compositionend", onCompositionEnd);
    scroller?.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("resize", onResize);

    const observer = new ResizeObserver(onResize);
    observer.observe(root);
    if (columnRef.current) observer.observe(columnRef.current);

    // 모드 진입 직후 첫 위치와 스크롤을 한 번 맞춘다.
    schedule({ scroll: true, instant: true });

    return () => {
      editor.off("transaction", onTransaction);
      editor.off("selectionUpdate", onSelectionOrUpdate);
      editor.off("focus", onSelectionOrUpdate);
      dom.removeEventListener("compositionstart", onCompositionStart);
      dom.removeEventListener("compositionupdate", onCompositionUpdate);
      dom.removeEventListener("compositionend", onCompositionEnd);
      scroller?.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
      observer.disconnect();
      cancelScrollAnim();
      if (lampFrame) window.cancelAnimationFrame(lampFrame);
    };
  }, [editor, enabled, rootRef, columnRef]);
}

/** 본문 뒤(z-0)에 깔리는 따뜻한 앰버/골드빛 원뿔 스포트라이트 레이어 */
export function TypewriterLampBackdrop() {
  return (
    <div aria-hidden="true" className="typewriter-lamp-backdrop">
      <div className="typewriter-lamp-mover typewriter-lamp-cone-track">
        <div className="typewriter-lamp-cone" />
      </div>
    </div>
  );
}

/** 본문 위(z-20)의 앰비언트 비네트, 레일 바, 3도트 슬라이딩 램프 캐리지 */
export function TypewriterLampForeground() {
  return (
    <div aria-hidden="true" className="typewriter-lamp-foreground">
      <div className="typewriter-lamp-vignette">
        <div className="typewriter-lamp-mover typewriter-lamp-vignette-track">
          <div className="typewriter-lamp-vignette-sheet" />
        </div>
      </div>
      <div className="typewriter-lamp-below-rail" />
      <div data-testid="typewriter-lamp-rail" className="typewriter-lamp-rail">
        <div className="typewriter-lamp-mover typewriter-lamp-rail-glint-track">
          <div className="typewriter-lamp-rail-glint" />
        </div>
      </div>
      <div className="typewriter-lamp-mover typewriter-lamp-carriage-track">
        <div data-testid="typewriter-lamp-carriage" className="typewriter-lamp-carriage">
          <span className="typewriter-lamp-emitter" />
          <span className="typewriter-lamp-dots">
            <span />
            <span />
            <span />
          </span>
        </div>
      </div>
    </div>
  );
}
