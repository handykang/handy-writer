import { reviseProgress } from "@shared/revise-parts";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Loader2, LocateFixed, Lock, PenLine, Search, Square } from "lucide-react";
import { useEffect, useState } from "react";

import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

import { useAiStore } from "../model/use-ai-store";
import type { CursorTone, OffscreenCursorBadge, ReviseOverlayState } from "./revise-cursor-overlay";
import { computeTwoPassOverallPercent, formatElapsed, ReviseProgressDetails, STAGES, TWO_PASS_STAGES } from "./revise-progress-details";

const BADGE_ICON_COLOR: Record<CursorTone, string> = {
  brief: "text-[var(--revise-brief)]",
  "worker-0": "text-[var(--revise-worker-0)]",
  "worker-1": "text-[var(--revise-worker-1)]",
  single: "text-[var(--revise-single)]",
};

function OffscreenPill({
  direction,
  badge,
  onClick,
}: {
  direction: "up" | "down";
  badge: OffscreenCursorBadge;
  onClick: () => void;
}) {
  const t = useT();
  const ArrowIcon = direction === "up" ? ArrowUp : ArrowDown;
  const ModeIcon = badge.mode === "search" ? Search : PenLine;
  return (
    <button
      type="button"
      data-testid={`ai-offscreen-${direction}`}
      aria-label={direction === "up" ? t("화면 위쪽의 AI 위치로 이동") : t("화면 아래쪽의 AI 위치로 이동")}
      onClick={onClick}
      className="pointer-events-auto inline-flex max-w-64 items-center gap-1.5 rounded-full border bg-card/95 px-2.5 py-1 text-xs font-medium text-foreground shadow-md backdrop-blur-md transition-colors hover:bg-accent"
    >
      <ArrowIcon className="size-3 shrink-0 text-muted-foreground" />
      <ModeIcon aria-hidden="true" className={cn("size-3 shrink-0 stroke-[2.25]", BADGE_ICON_COLOR[badge.tone])} />
      <span className="shrink-0">{badge.label}</span>
      {badge.sectionTitle && <span className="min-w-0 truncate text-muted-foreground">· {badge.sectionTitle}</span>}
      {badge.detail && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{badge.detail}</span>}
    </button>
  );
}

/**
 * 퇴고 진행 중 에디터 하단에 띄우는 컴팩트 플로팅 HUD + 뷰포트 밖 오프스크린 배지 + 펼침 상세 드로어.
 * 에디터 본문은 그대로 보여 주면서 진행 상태·따라가기·상세 보기·중지(Esc)를 한곳에서 다룬다.
 */
export function ReviseFloatingHud({ overlay, lampMode }: { overlay: ReviseOverlayState; lampMode: boolean }) {
  const t = useT();
  const run = useAiStore((s) => s.run);
  const settings = useAiStore((s) => s.settings);
  const loadSettings = useAiStore((s) => s.loadSettings);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!overlay.active) return;
    if (!settings) void loadSettings();
  }, [overlay.active, settings, loadSettings]);

  useEffect(() => {
    if (!overlay.active) return;
    setDetailsOpen(false);
  }, [overlay.active, run.id]);

  useEffect(() => {
    if (!overlay.active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [overlay.active]);

  // 전체 화면 모달이 닫혀 있는 동안에도 Escape 키로 퇴고를 중지할 수 있게 한다.
  useEffect(() => {
    if (!overlay.active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      void useAiStore.getState().cancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [overlay.active]);

  if (!overlay.active || !run.context) return null;

  const { cancel } = useAiStore.getState();
  const elapsed = formatElapsed(run.startedAt, now);
  const twoPass = run.twoPass;
  const source = run.ranges ? run.ranges.reduce((n, r) => n + r.end - r.start, 0) : run.context.text.length;

  const singleProgress = twoPass ? null : reviseProgress(run.raw, source);
  const singleStage = singleProgress ? STAGES.find((s) => s.key === singleProgress.stage) : null;

  const twoPassStage = twoPass ? TWO_PASS_STAGES.find((s) => s.key === twoPass.phase) : null;
  const doneSections = twoPass ? twoPass.sections.filter((s) => s.status === "done").length : 0;
  const totalSections = twoPass ? twoPass.sections.length : 0;
  const overallPercent = twoPass ? computeTwoPassOverallPercent(twoPass) : (singleProgress?.percent ?? 0);

  const showBar = (twoPass && twoPass.phase === "sections") || (!twoPass && singleProgress?.stage === "writing");
  const barLabel = twoPass ? t("섹션별 고치기") : t("고친 글 쓰기");

  const headline = twoPass ? t(twoPassStage?.label ?? "전체 맥락 브리프") : t(singleStage?.label ?? "글을 읽고 고칠 곳 찾기");
  const subDetail = twoPass
    ? twoPass.phase === "brief"
      ? twoPass.thinkingSummary || t("글 전체를 읽고 맥락을 정리하는 중…")
      : twoPass.phase === "sections"
        ? `${overallPercent}%`
        : twoPass.totalNotes > 0
          ? t("{count}개", { count: twoPass.totalNotes })
          : ""
    : singleProgress?.stage === "reading"
      ? run.thinking || run.status || t("모델이 글을 읽는 중…")
      : singleProgress?.stage === "writing"
        ? `${singleProgress.percent}%`
        : singleProgress?.stage === "notes"
          ? t("{count}개", { count: singleProgress.notes })
          : "";

  return (
    <>
      {overlay.offscreenTop.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex flex-wrap justify-center gap-1.5 px-4">
          {overlay.offscreenTop.map((badge) => (
            <OffscreenPill
              key={badge.id}
              direction="up"
              badge={badge}
              onClick={() => overlay.jumpToCursor(badge.id, badge.sectionIndex)}
            />
          ))}
        </div>
      )}

      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center gap-2 px-4",
          lampMode ? "bottom-6" : "bottom-11",
        )}
      >
        {overlay.offscreenBottom.length > 0 && !detailsOpen && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {overlay.offscreenBottom.map((badge) => (
              <OffscreenPill
                key={badge.id}
                direction="down"
                badge={badge}
                onClick={() => overlay.jumpToCursor(badge.id, badge.sectionIndex)}
              />
            ))}
          </div>
        )}

        {detailsOpen && (
          <div
            data-testid="revise-details-drawer"
            className="pointer-events-auto max-h-[min(52vh,420px)] w-full max-w-2xl overflow-y-auto rounded-xl border bg-card/95 p-3.5 text-card-foreground shadow-xl backdrop-blur-md"
          >
            <ReviseProgressDetails onSelectSection={(idx) => overlay.jumpToSection(idx)} />
          </div>
        )}

        <section
          aria-label={t("퇴고 진행")}
          data-testid="revise-floating-hud"
          className="pointer-events-auto w-full max-w-2xl overflow-hidden rounded-xl border bg-card/95 text-card-foreground shadow-lg backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
              <span aria-current="step" className="shrink-0 text-sm font-medium text-foreground">
                {headline}
              </span>
              {twoPass && (
                <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary tabular-nums">
                  {t("{done}/{total} 섹션", { done: doneSections, total: totalSections })}
                </span>
              )}
              {subDetail && <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">{subDetail}</span>}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                title={t("퇴고 중에는 편집할 수 없어요")}
                className="hidden items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline-flex"
              >
                <Lock className="size-3" />
              </span>
              <span aria-label={t("걸린 시간")} className="text-xs text-muted-foreground tabular-nums">
                {elapsed}
              </span>

              {!overlay.following && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 gap-1 px-2 text-xs"
                  title={t("AI 위치로 이동해 자동 따라가기를 다시 켜요")}
                  onClick={overlay.resumeFollow}
                >
                  <LocateFixed className="size-3.5" />
                  {t("따라가기")}
                </Button>
              )}

              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-xs"
                aria-expanded={detailsOpen}
                aria-label={detailsOpen ? t("진행 상세 접기") : t("진행 상세 열기")}
                onClick={() => setDetailsOpen((open) => !open)}
              >
                {detailsOpen ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                {detailsOpen ? t("상세 접기") : t("상세 보기")}
              </Button>

              <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => void cancel()}>
                <Square className="size-3" />
                {t("중지")}
              </Button>
            </div>
          </div>

          {showBar && (
            <div
              role="progressbar"
              aria-label={barLabel}
              aria-valuenow={overallPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1 w-full bg-muted"
            >
              <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${overallPercent}%` }} />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
