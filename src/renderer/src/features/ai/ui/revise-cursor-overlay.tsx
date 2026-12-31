import { reviseProgress } from "@shared/revise-parts";
import type { Editor } from "@tiptap/core";
import { PenLine, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  REVISE_HIGHLIGHT_META,
  type ReviseHighlightRange,
} from "@/features/editor/lib/revise-highlight";
import {
  buildReviseLineMap,
  pickActiveBlock,
  resolveSectionBlocks,
  resolveVisibleBlockTarget,
  type BlockLineEntry,
  type ReviseLineMap,
} from "@/features/editor/lib/revise-line-map";
import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import { useAiStore } from "../model/use-ai-store";

export type CursorTone = "brief" | "worker-0" | "worker-1" | "single";
export type CursorMode = "search" | "pen";

export interface ActiveCursorVisual {
  id: string;
  tone: CursorTone;
  mode: CursorMode;
  label: string;
  detail: string;
  sectionTitle: string;
  sectionIndex: number | null;
  x: number;
  y: number;
}

export interface OffscreenCursorBadge {
  id: string;
  tone: CursorTone;
  mode: CursorMode;
  label: string;
  detail: string;
  sectionTitle: string;
  sectionIndex: number | null;
}

export interface ReviseOverlayState {
  active: boolean;
  cursors: ActiveCursorVisual[];
  offscreenTop: OffscreenCursorBadge[];
  offscreenBottom: OffscreenCursorBadge[];
  following: boolean;
  resumeFollow: () => void;
  jumpToSection: (sectionIndex: number) => void;
  jumpToCursor: (cursorId: string, sectionIndex: number | null) => void;
}

interface CursorPlan {
  id: string;
  tone: CursorTone;
  mode: CursorMode;
  label: string;
  detail: string;
  sectionTitle: string;
  sectionIndex: number | null;
  blocks: BlockLineEntry[];
  preferredIndex: number;
  percent: number;
}

interface UseReviseOverlayOptions {
  editor: Editor | null;
  path: string;
  isMain: boolean;
  columnRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  lampMode: boolean;
}

const BRIEF_SWEEP_MS = 950;
const HUD_SAFE_BOTTOM_PX = 124;
const TOP_SAFE_PX = 28;
const LAMP_RAIL_RATIO = 0.24;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * 퇴고 진행 중(running) 메인 에디터에 AI 커서 위치, ProseMirror 블록 하이라이트,
 * 오프스크린 배지, 사용자 스크롤 존중 자동 추종(Follow)을 연결한다.
 */
export function useReviseOverlay({
  editor,
  path,
  isMain,
  columnRef,
  contentRef,
  lampMode,
}: UseReviseOverlayOptions): ReviseOverlayState {
  const t = useT();
  const run = useAiStore((s) => s.run);
  const active = Boolean(isMain && editor && !editor.isDestroyed && run.task === "revise" && run.phase === "running" && run.context && run.notePath === path);

  // Pass 1(brief) 동안 보라색 "문맥" 커서가 문서의 섹션들을 차분히 훑도록 단계를 올린다.
  const [briefStep, setBriefStep] = useState(0);
  const [following, setFollowing] = useState(true);
  const [pinnedSection, setPinnedSection] = useState<number | null>(null);
  const [cursors, setCursors] = useState<ActiveCursorVisual[]>([]);
  const [offscreenTop, setOffscreenTop] = useState<OffscreenCursorBadge[]>([]);
  const [offscreenBottom, setOffscreenBottom] = useState<OffscreenCursorBadge[]>([]);

  const followingRef = useRef(following);
  followingRef.current = following;
  const pinnedSectionRef = useRef(pinnedSection);
  pinnedSectionRef.current = pinnedSection;
  const lastScrollTargetRef = useRef<string>("");

  // 퇴고 요청이 새로 시작되면 줄 매핑을 한 번 만들고 상태를 초기화한다.
  const lineMap = useMemo<ReviseLineMap | null>(() => {
    if (!active || !editor || editor.isDestroyed || !run.context) return null;
    return buildReviseLineMap(editor, run.context);
    // run.id가 같으면 편집이 잠겨 있어 문서 구조가 바뀌지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, editor, run.id]);

  useEffect(() => {
    if (!active) {
      setFollowing(true);
      setPinnedSection(null);
      setBriefStep(0);
      setCursors([]);
      setOffscreenTop([]);
      setOffscreenBottom([]);
      lastScrollTargetRef.current = "";
      return;
    }
    setFollowing(true);
    setPinnedSection(null);
    setBriefStep(0);
    lastScrollTargetRef.current = "";
  }, [active, run.id]);

  // Pass 1 브리프 중 섹션 스캔 타이머 (reduced-motion이면 고정)
  const isBriefPhase = active && run.twoPass?.phase === "brief";
  const briefSectionCount = run.twoPass?.sections.length ?? 0;
  useEffect(() => {
    if (!isBriefPhase || briefSectionCount <= 1 || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setBriefStep((prev) => (prev + 1) % briefSectionCount);
    }, BRIEF_SWEEP_MS);
    return () => window.clearInterval(timer);
  }, [isBriefPhase, briefSectionCount]);

  // 현재 진행 스냅샷에서 하이라이트 범위와 커서 계획을 계산한다.
  const computed = useMemo<{ highlights: ReviseHighlightRange[]; plans: CursorPlan[] }>(() => {
    if (!active || !lineMap || !run.context) return { highlights: [], plans: [] };
    const highlights: ReviseHighlightRange[] = [];
    const plans: CursorPlan[] = [];
    const twoPass = run.twoPass;

    if (twoPass) {
      if (twoPass.phase === "brief") {
        const count = twoPass.sections.length;
        const targetIdx = count > 0 ? briefStep % count : 0;
        const targetSec = twoPass.sections[targetIdx];
        const blocks = targetSec ? resolveSectionBlocks(lineMap, targetSec) : lineMap.entries;
        for (let i = 0; i < blocks.length; i++) {
          const b = blocks[i]!;
          highlights.push({ pos: b.pos, endPos: b.endPos, tone: "brief", active: i === 0 });
        }
        plans.push({
          id: "brief",
          tone: "brief",
          mode: "search",
          label: t("문맥"),
          detail: t("훑는 중"),
          sectionTitle: targetSec?.title || t("전체 맥락 브리프"),
          sectionIndex: targetSec?.index ?? null,
          blocks,
          preferredIndex: 0,
          percent: 0,
        });
      } else if (twoPass.phase === "sections") {
        const multi = twoPass.sections.length >= 2;
        const usedSlots = new Set<number>();
        const activeSections = twoPass.sections.filter((s) => s.status === "analyzing" || s.status === "writing");

        for (const section of twoPass.sections) {
          const blocks = resolveSectionBlocks(lineMap, section);
          if (section.status === "done") {
            for (const b of blocks) highlights.push({ pos: b.pos, endPos: b.endPos, tone: "done" });
            continue;
          }
          if (section.status !== "analyzing" && section.status !== "writing") continue;

          let slot = section.workerId ?? 0;
          if (section.workerId === undefined && usedSlots.has(slot)) slot = 1;
          usedSlots.add(slot);
          const normalizedSlot = slot % 2;
          const tone: CursorTone = normalizedSlot === 0 ? "worker-0" : "worker-1";
          const picked = pickActiveBlock(blocks, section.status, section.percent);
          const activeIdx = picked?.index ?? 0;

          for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i]!;
            highlights.push({ pos: b.pos, endPos: b.endPos, tone, active: i === activeIdx });
          }

          const label = multi ? (normalizedSlot === 0 ? t("퇴고 1") : t("퇴고 2")) : t("퇴고");
          const detail = section.status === "analyzing" ? t("분석 중") : `${section.percent}%`;
          const mode: CursorMode = section.status === "analyzing" ? "search" : "pen";
          plans.push({
            id: `worker-${normalizedSlot}`,
            tone,
            mode,
            label,
            detail,
            sectionTitle: section.title || t("제목 앞 글"),
            sectionIndex: section.index,
            blocks,
            preferredIndex: activeIdx,
            percent: section.percent,
          });
        }

        // 모든 섹션이 막 끝나고 finalize 직전일 때 마지막 완료 섹션을 살짝 비춘다.
        if (activeSections.length === 0 && twoPass.sections.length > 0) {
          const last = twoPass.sections[twoPass.sections.length - 1]!;
          const blocks = resolveSectionBlocks(lineMap, last);
          plans.push({
            id: "brief",
            tone: "brief",
            mode: "pen",
            label: t("문맥"),
            detail: t("정리 중"),
            sectionTitle: last.title || t("제목 앞 글"),
            sectionIndex: last.index,
            blocks,
            preferredIndex: Math.max(0, blocks.length - 1),
            percent: 100,
          });
        }
      } else {
        // finalize
        for (const section of twoPass.sections) {
          for (const b of resolveSectionBlocks(lineMap, section)) {
            highlights.push({ pos: b.pos, endPos: b.endPos, tone: "done" });
          }
        }
        const last = twoPass.sections[twoPass.sections.length - 1];
        const blocks = last ? resolveSectionBlocks(lineMap, last) : lineMap.entries;
        plans.push({
          id: "brief",
          tone: "brief",
          mode: "pen",
          label: t("문맥"),
          detail: t("정리 중"),
          sectionTitle: last?.title || t("고친 점·제안 정리"),
          sectionIndex: last?.index ?? null,
          blocks,
          preferredIndex: Math.max(0, blocks.length - 1),
          percent: 100,
        });
      }
    } else {
      // 단일 호출 폴백 (800자 미만 / 1섹션 / 선택 영역 퇴고)
      const sourceLength =
        run.ranges && run.context ? run.ranges.reduce((n, r) => n + r.end - r.start, 0) : run.context.text.length;
      const p = reviseProgress(run.raw, sourceLength);
      const blocks = lineMap.entries;
      const picked = pickActiveBlock(blocks, p.stage, p.percent);
      const activeIdx = picked?.index ?? 0;

      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]!;
        highlights.push({ pos: b.pos, endPos: b.endPos, tone: "single", active: i === activeIdx });
      }
      const detail = p.stage === "reading" ? t("분석 중") : p.stage === "writing" ? `${p.percent}%` : t("정리 중");
      const mode: CursorMode = p.stage === "reading" ? "search" : "pen";
      plans.push({
        id: "single",
        tone: "single",
        mode,
        label: t("퇴고"),
        detail,
        sectionTitle: run.context.hasSelection ? t("선택 부분") : t("본문 전체"),
        sectionIndex: null,
        blocks,
        preferredIndex: activeIdx,
        percent: p.percent,
      });
    }

    return { highlights, plans };
  }, [active, briefStep, lineMap, run.context, run.ranges, run.raw, run.twoPass, t]);

  const plansRef = useRef(computed.plans);
  plansRef.current = computed.plans;

  // ProseMirror 블록 하이라이트 장식 적용/정리
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (!active) {
      editor.view.dispatch(editor.state.tr.setMeta(REVISE_HIGHLIGHT_META, null));
      return;
    }
    editor.view.dispatch(editor.state.tr.setMeta(REVISE_HIGHLIGHT_META, computed.highlights));
  }, [active, computed.highlights, editor]);

  useEffect(() => {
    return () => {
      if (editor && !editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(REVISE_HIGHLIGHT_META, null));
      }
    };
  }, [editor]);

  const scrollBlockIntoView = useCallback(
    (rect: DOMRect, scroller: HTMLElement, force = false) => {
      const box = scroller.getBoundingClientRect();
      const bottomMargin = lampMode ? Math.max(HUD_SAFE_BOTTOM_PX, box.height * LAMP_RAIL_RATIO + 40) : HUD_SAFE_BOTTOM_PX;
      const inView = rect.top >= box.top + TOP_SAFE_PX && rect.bottom <= box.bottom - bottomMargin;
      if (!force && inView) return;
      const desiredRatio = lampMode ? 0.28 : 0.3;
      const targetTop = Math.max(0, scroller.scrollTop + (rect.top - box.top) - box.height * desiredRatio);
      scroller.scrollTo({ top: targetTop, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    },
    [lampMode],
  );

  // DOM 좌표를 재서 커서 좌표와 위/아래 오프스크린 배지를 갱신한다.
  const measure = useCallback(
    (allowAutoScroll: boolean) => {
      if (!active || !editor || editor.isDestroyed) return;
      const wrapper = contentRef.current;
      const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
      if (!wrapper || !scroller) return;

      const wrapperRect = wrapper.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const bottomMargin = lampMode ? Math.max(HUD_SAFE_BOTTOM_PX, scrollerRect.height * LAMP_RAIL_RATIO + 36) : HUD_SAFE_BOTTOM_PX;

      const nextCursors: ActiveCursorVisual[] = [];
      const nextTop: OffscreenCursorBadge[] = [];
      const nextBottom: OffscreenCursorBadge[] = [];
      const targetRects = new Map<string, { rect: DOMRect; sectionIndex: number | null; blockPos: number }>();

      for (const plan of plansRef.current) {
        const resolved = resolveVisibleBlockTarget(editor, plan.blocks, plan.preferredIndex);
        if (!resolved) continue;
        const { rect, entry } = resolved;
        targetRects.set(plan.id, { rect, sectionIndex: plan.sectionIndex, blockPos: entry.pos });

        // 활성 블록의 상단 가장자리 위를 따라 부드럽게 이동해 본문·제목 글자를 가리지 않게 배치한다.
        const maxX = Math.max(8, wrapperRect.width - 156);
        const relLeft = Math.max(8, rect.left - wrapperRect.left);
        const x = entry.isHeading
          ? maxX
          : Math.min(maxX, relLeft + 12 + ((plan.percent % 100) / 100) * Math.max(0, maxX - relLeft - 12));
        const y = entry.isHeading
          ? Math.max(0, rect.top - wrapperRect.top + Math.max(0, (rect.height - 28) / 2))
          : Math.max(-14, rect.top - wrapperRect.top - 14);

        nextCursors.push({
          id: plan.id,
          tone: plan.tone,
          mode: plan.mode,
          label: plan.label,
          detail: plan.detail,
          sectionTitle: plan.sectionTitle,
          sectionIndex: plan.sectionIndex,
          x,
          y,
        });

        const badge: OffscreenCursorBadge = {
          id: plan.id,
          tone: plan.tone,
          mode: plan.mode,
          label: plan.label,
          detail: plan.detail,
          sectionTitle: plan.sectionTitle,
          sectionIndex: plan.sectionIndex,
        };
        if (rect.bottom < scrollerRect.top + 12) nextTop.push(badge);
        else if (rect.top > scrollerRect.bottom - bottomMargin) nextBottom.push(badge);
      }

      setCursors(nextCursors);
      setOffscreenTop(nextTop);
      setOffscreenBottom(nextBottom);

      // 자동 추종: 멀티 커서 핑퐁을 막기 위해 단일 주 추적 커서만 스크롤한다.
      if (allowAutoScroll && followingRef.current && nextCursors.length > 0) {
        const pinned = pinnedSectionRef.current;
        const primary =
          (pinned !== null ? nextCursors.find((c) => c.sectionIndex === pinned) : undefined) ??
          [...nextCursors].sort((a, b) => (a.sectionIndex ?? 0) - (b.sectionIndex ?? 0))[0]!;
        const info = targetRects.get(primary.id);
        if (info) {
          const targetKey = `${primary.id}:${info.sectionIndex ?? "single"}:${info.blockPos}`;
          if (targetKey !== lastScrollTargetRef.current) {
            lastScrollTargetRef.current = targetKey;
            scrollBlockIntoView(info.rect, scroller, false);
          }
        }
      }
    },
    [active, columnRef, contentRef, editor, lampMode, scrollBlockIntoView],
  );

  // 진행 계획이 바뀔 때마다 좌표 재측정 + 필요 시 부드러운 추종 스크롤
  useEffect(() => {
    if (!active) return;
    const frame = window.requestAnimationFrame(() => measure(true));
    return () => window.cancelAnimationFrame(frame);
  }, [active, computed.plans, measure]);

  // 스크롤·리사이즈 감지 + 사용자 수동 스크롤 시 즉시 자동 추종 해제
  useEffect(() => {
    if (!active) return;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
    if (!scroller) return;

    let frame = 0;
    const scheduleMeasure = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure(false);
      });
    };

    const onUserScrollIntent = () => {
      if (followingRef.current) {
        followingRef.current = false;
        setFollowing(false);
      }
    };

    const onScrollerPointerDown = (event: PointerEvent) => {
      // 스크롤바 영역을 클릭·드래그한 경우 수동 스크롤로 간주한다.
      const rect = scroller.getBoundingClientRect();
      if (event.clientX >= rect.right - 20) onUserScrollIntent();
    };

    const onScroll = () => {
      scheduleMeasure();
    };

    scroller.addEventListener("wheel", onUserScrollIntent, { passive: true });
    scroller.addEventListener("touchmove", onUserScrollIntent, { passive: true });
    scroller.addEventListener("pointerdown", onScrollerPointerDown, { passive: true });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", scheduleMeasure);

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(scroller);
    if (columnRef.current) observer.observe(columnRef.current);
    if (contentRef.current) observer.observe(contentRef.current);

    return () => {
      scroller.removeEventListener("wheel", onUserScrollIntent);
      scroller.removeEventListener("touchmove", onUserScrollIntent);
      scroller.removeEventListener("pointerdown", onScrollerPointerDown);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", scheduleMeasure);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [active, columnRef, contentRef, measure]);

  const jumpToSection = useCallback(
    (sectionIndex: number) => {
      if (!active || !editor || editor.isDestroyed || !lineMap) return;
      const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
      const section = run.twoPass?.sections.find((s) => s.index === sectionIndex);
      if (!scroller || !section) return;
      const blocks = resolveSectionBlocks(lineMap, section);
      const picked = pickActiveBlock(blocks, section.status, section.percent);
      const target = resolveVisibleBlockTarget(editor, blocks, picked?.index ?? 0);
      if (!target) return;
      pinnedSectionRef.current = sectionIndex;
      setPinnedSection(sectionIndex);
      followingRef.current = true;
      setFollowing(true);
      lastScrollTargetRef.current = "";
      scrollBlockIntoView(target.rect, scroller, true);
    },
    [active, columnRef, editor, lineMap, run.twoPass?.sections, scrollBlockIntoView],
  );

  const jumpToCursor = useCallback(
    (cursorId: string, sectionIndex: number | null) => {
      if (sectionIndex !== null) {
        jumpToSection(sectionIndex);
        return;
      }
      if (!active || !editor || editor.isDestroyed) return;
      const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
      const plan = plansRef.current.find((p) => p.id === cursorId);
      if (!scroller || !plan) return;
      const target = resolveVisibleBlockTarget(editor, plan.blocks, plan.preferredIndex);
      if (!target) return;
      followingRef.current = true;
      setFollowing(true);
      lastScrollTargetRef.current = "";
      scrollBlockIntoView(target.rect, scroller, true);
    },
    [active, columnRef, editor, jumpToSection, scrollBlockIntoView],
  );

  const resumeFollow = useCallback(() => {
    if (!active || !editor || editor.isDestroyed) return;
    const scroller = columnRef.current?.closest<HTMLElement>("[data-note-scroller]") ?? null;
    followingRef.current = true;
    setFollowing(true);
    pinnedSectionRef.current = null;
    setPinnedSection(null);
    lastScrollTargetRef.current = "";
    const first = [...plansRef.current].sort((a, b) => (a.sectionIndex ?? 0) - (b.sectionIndex ?? 0))[0];
    if (scroller && first) {
      const target = resolveVisibleBlockTarget(editor, first.blocks, first.preferredIndex);
      if (target) scrollBlockIntoView(target.rect, scroller, true);
    }
    window.requestAnimationFrame(() => measure(true));
  }, [active, columnRef, editor, measure, scrollBlockIntoView]);

  return {
    active,
    cursors,
    offscreenTop,
    offscreenBottom,
    following,
    resumeFollow,
    jumpToSection,
    jumpToCursor,
  };
}

const TONE_CLASS: Record<CursorTone, string> = {
  brief: "ai-cursor-brief",
  "worker-0": "ai-cursor-worker-0",
  "worker-1": "ai-cursor-worker-1",
  single: "ai-cursor-single",
};

/**
 * 에디터 본문 래퍼(columnRef 내부)에 절대 배치되는 AI 퇴고 상태 배지 레이어.
 * 실제 OS 마우스 포인터와 구분되도록 단계별 아이콘(읽기·분석=돋보기, 수정·작성=펜)과 역할 배지를 표시하며,
 * 스크롤과 함께 문서에 자연스럽게 붙어 다니고 transform: translate3d로 부드럽게 이동한다.
 */
export function ReviseCursorLayer({ cursors }: { cursors: readonly ActiveCursorVisual[] }) {
  const t = useT();
  if (cursors.length === 0) return null;

  return (
    <div aria-label={t("AI 퇴고 커서")} aria-live="polite" className="pointer-events-none absolute inset-0 z-15 overflow-visible select-none">
      {cursors.map((cursor) => {
        const Icon = cursor.mode === "search" ? Search : PenLine;
        return (
          <div
            key={cursor.id}
            data-testid="ai-revise-cursor"
            data-cursor-id={cursor.id}
            data-cursor-tone={cursor.tone}
            data-cursor-mode={cursor.mode}
            style={{ transform: `translate3d(${Math.round(cursor.x)}px, ${Math.round(cursor.y)}px, 0)` }}
            className={cn("ai-revise-cursor absolute top-0 left-0", TONE_CLASS[cursor.tone])}
          >
            <div className="ai-revise-badge inline-flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-1 text-[11px] leading-tight font-medium whitespace-nowrap text-white">
              <span
                aria-hidden="true"
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/22 shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]"
              >
                <Icon
                  className={cn(
                    "size-3 shrink-0 stroke-[2.25]",
                    cursor.mode === "search" ? "ai-revise-icon-search" : "ai-revise-icon-pen",
                  )}
                />
              </span>
              <span>{cursor.label}</span>
              {cursor.detail && <span className="opacity-90 tabular-nums">{cursor.detail}</span>}
              <span aria-hidden="true" className="ai-revise-pulse size-1.5 shrink-0 rounded-full bg-white/90" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
