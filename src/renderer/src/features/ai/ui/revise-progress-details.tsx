import type { ReviseProgressSnapshot, ReviseSectionStatus } from "@shared/ai";
import { reviseProgress } from "@shared/revise-parts";
import { ChevronRight, Circle, CircleCheck, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";

import { intlLocale, useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import { useAiStore } from "../model/use-ai-store";

export const STAGES = [
  { key: "reading", label: "글을 읽고 고칠 곳 찾기" },
  { key: "writing", label: "고친 글 쓰기" },
  { key: "notes", label: "고친 점 정리" },
  { key: "suggestions", label: "제안 정리" },
] as const;

export const TWO_PASS_STAGES = [
  { key: "brief", label: "전체 맥락 브리프" },
  { key: "sections", label: "섹션별 고치기" },
  { key: "finalize", label: "고친 점·제안 정리" },
] as const;

export function formatElapsed(startedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function computeTwoPassOverallPercent(twoPass: ReviseProgressSnapshot): number {
  const totalSections = twoPass.sections.length;
  if (totalSections === 0) return 0;
  return Math.min(
    100,
    Math.round(
      twoPass.sections.reduce(
        (sum, s) => sum + (s.status === "done" ? 100 : s.status === "writing" ? s.percent : s.status === "analyzing" ? 5 : 0),
        0,
      ) / totalSections,
    ),
  );
}

const charCount = (n: number, t: ReturnType<typeof useT>) => t("{count}자", { count: n.toLocaleString(intlLocale()) });

function SectionStatusIcon({ status }: { status: ReviseSectionStatus }) {
  if (status === "done") return <CircleCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  if (status === "analyzing" || status === "writing") return <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />;
  if (status === "error") return <X className="size-3.5 shrink-0 text-destructive" />;
  return <Circle className="size-3.5 shrink-0 text-muted-foreground/50" />;
}

function WorkerDot({ workerId }: { workerId?: number }) {
  if (workerId === undefined) return null;
  const tone = workerId % 2 === 0 ? "bg-[var(--revise-worker-0)]" : "bg-[var(--revise-worker-1)]";
  return <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", tone)} />;
}

function TwoPassReviseProgress({
  twoPass,
  source,
  elapsed,
  onSelectSection,
}: {
  twoPass: ReviseProgressSnapshot;
  source: number;
  elapsed: string;
  onSelectSection?: (sectionIndex: number) => void;
}) {
  const t = useT();
  const settings = useAiStore((s) => s.settings);
  const [briefOpen, setBriefOpen] = useState(true);
  const current = TWO_PASS_STAGES.findIndex((s) => s.key === twoPass.phase);
  const totalSections = twoPass.sections.length;
  const doneSections = twoPass.sections.filter((s) => s.status === "done").length;
  const overallPercent = computeTwoPassOverallPercent(twoPass);
  const activeModel =
    settings?.provider === "claude-cli"
      ? settings.claudeModel
      : settings?.provider === "anthropic"
        ? settings.anthropicModel
        : settings?.openaiModel ?? "";
  const liveSection = twoPass.liveSectionIndex !== null ? twoPass.sections[twoPass.liveSectionIndex] : null;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border bg-muted/30 p-3.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{t("{chars} 퇴고 중", { chars: charCount(source, t) })}</span>
          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary tabular-nums">
            {t("{done}/{total} 섹션", { done: doneSections, total: totalSections })}
          </span>
          {activeModel && <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{activeModel}</span>}
          <span className="ml-auto tabular-nums">{elapsed}</span>
        </div>

        <ol aria-label={t("퇴고 단계")} className="space-y-1.5">
          {TWO_PASS_STAGES.map((stage, i) => {
            const state = i < current ? "done" : i === current ? "now" : "todo";
            const detail =
              state !== "now"
                ? stage.key === "sections" && state === "done"
                  ? t("{done}/{total} 완료", { done: doneSections, total: totalSections })
                  : ""
                : stage.key === "brief"
                  ? twoPass.thinkingSummary || t("글 전체를 읽고 맥락을 정리하는 중…")
                  : stage.key === "sections"
                    ? `${overallPercent}%`
                    : twoPass.totalNotes > 0
                      ? t("{count}개", { count: twoPass.totalNotes })
                      : "";
            return (
              <li
                key={stage.key}
                aria-current={state === "now" ? "step" : undefined}
                className={cn("flex items-center gap-2 text-sm", state === "todo" && "text-muted-foreground/60")}
              >
                {state === "done" ? (
                  <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : state === "now" ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                ) : (
                  <Circle className="size-4 shrink-0" />
                )}
                <span className={cn("shrink-0", state === "now" && "font-medium")}>{t(stage.label)}</span>
                {detail && <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">{detail}</span>}
              </li>
            );
          })}
        </ol>

        {twoPass.phase === "sections" && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${overallPercent}%` }} />
          </div>
        )}

        {twoPass.brief && (
          <details open={briefOpen} onToggle={(event) => setBriefOpen(event.currentTarget.open)} className="group rounded-md border bg-background/80 px-2.5 py-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-foreground select-none [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
              <Sparkles className="size-3.5 shrink-0 text-primary" />
              <span>{t("전체 맥락 브리프")}</span>
              {twoPass.totalSuggestions > 0 && (
                <span className="ml-auto text-[11px] font-normal text-muted-foreground tabular-nums">{t("제안 {count}개", { count: twoPass.totalSuggestions })}</span>
              )}
            </summary>
            <p className="mt-1.5 max-h-36 overflow-y-auto pl-5 text-xs leading-5 whitespace-pre-wrap text-muted-foreground">{twoPass.brief}</p>
          </details>
        )}

        <ul aria-label={t("섹션별 퇴고 진행")} className="space-y-1.5 pt-0.5">
          {twoPass.sections.map((section) => {
            const active = section.status === "analyzing" || section.status === "writing";
            const statusText =
              section.status === "pending"
                ? t("대기")
                : section.status === "analyzing"
                  ? t("분석 중")
                  : section.status === "writing"
                    ? `${t("고치는 중")} ${section.percent}%`
                    : section.status === "done"
                      ? section.notesCount > 0
                        ? t("완료 · {count}개 수정", { count: section.notesCount })
                        : t("완료")
                      : t("오류");
            return (
              <li
                key={section.index}
                data-section-status={section.status}
                aria-current={active ? "true" : undefined}
                onClick={onSelectSection ? () => onSelectSection(section.index) : undefined}
                className={cn(
                  "rounded-md border px-2.5 py-2 transition-colors",
                  onSelectSection && "cursor-pointer hover:border-primary/50",
                  active ? "border-primary/35 bg-primary/5" : section.status === "done" ? "border-border/70 bg-background/60" : "border-border/50 bg-background/30 opacity-70",
                )}
              >
                <div className="flex items-center gap-2 text-xs">
                  {active ? <WorkerDot workerId={section.workerId} /> : null}
                  <SectionStatusIcon status={section.status} />
                  <span className={cn("min-w-0 flex-1 truncate text-[13px]", active ? "font-medium text-foreground" : "text-foreground/90")}>
                    {section.title || t("제목 앞 글")}
                  </span>
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    L{section.startLine}–L{section.endLine}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-[11px] font-medium tabular-nums",
                      section.status === "done"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : active
                          ? "text-primary"
                          : section.status === "error"
                            ? "text-destructive"
                            : "text-muted-foreground",
                    )}
                  >
                    {statusText}
                  </span>
                </div>
                {section.status === "writing" && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${section.percent}%` }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {twoPass.livePreview && (
        <div className="space-y-1.5">
          {liveSection && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums">L{liveSection.startLine}–L{liveSection.endLine}</span>
              <span className="truncate">{liveSection.title || t("제목 앞 글")}</span>
            </p>
          )}
          <p className="text-sm leading-7 whitespace-pre-wrap text-muted-foreground">{twoPass.livePreview}</p>
        </div>
      )}
    </div>
  );
}

/** 퇴고 상세 진행 내용 (플로팅 HUD 펼침 드로어에서 2패스·단일 호출 모두 보여 준다). */
export function ReviseProgressDetails({ onSelectSection }: { onSelectSection?: (sectionIndex: number) => void }) {
  const t = useT();
  const run = useAiStore((s) => s.run);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const source = run.ranges && run.context ? run.ranges.reduce((n, r) => n + r.end - r.start, 0) : (run.context?.text.length ?? 0);
  const seconds = Math.max(0, Math.floor((now - run.startedAt) / 1000));
  const elapsed = formatElapsed(run.startedAt, now);

  if (run.twoPass) {
    return <TwoPassReviseProgress twoPass={run.twoPass} source={source} elapsed={elapsed} onSelectSection={onSelectSection} />;
  }

  const progress = reviseProgress(run.raw, source);
  const current = STAGES.findIndex((s) => s.key === progress.stage);
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{t("{chars} 퇴고 중", { chars: charCount(source, t) })}</span>
          <span className="ml-auto tabular-nums">{elapsed}</span>
        </div>
        <ol className="space-y-1.5">
          {STAGES.map((stage, i) => {
            const state = i < current ? "done" : i === current ? "now" : "todo";
            const detail =
              state !== "now"
                ? ""
                : stage.key === "reading"
                  ? run.thinking || run.status || t("모델이 글을 읽는 중…")
                  : stage.key === "writing"
                    ? `${progress.percent}%`
                    : stage.key === "notes"
                      ? t("{count}개", { count: progress.notes })
                      : "";
            return (
              <li
                key={stage.key}
                aria-current={state === "now" ? "step" : undefined}
                className={cn("flex items-center gap-2 text-sm", state === "todo" && "text-muted-foreground/60")}
              >
                {state === "done" ? (
                  <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : state === "now" ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                ) : (
                  <Circle className="size-4 shrink-0" />
                )}
                <span className={cn("shrink-0", state === "now" && "font-medium")}>{t(stage.label)}</span>
                {detail && <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">{detail}</span>}
              </li>
            );
          })}
        </ol>
        {progress.stage === "writing" && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${progress.percent}%` }} />
          </div>
        )}
        {progress.stage === "reading" && seconds >= 20 && (
          <p className="text-xs text-muted-foreground">
            {t("글 전체를 읽고 판단한 뒤에 고친 글을 쓰기 시작해요. 글이 길면 이 단계가 1~2분 걸릴 수 있어요. 급하면 중지하고 필요한 부분만 골라 퇴고해 보세요.")}
          </p>
        )}
      </div>
      {run.output && <p className="text-sm leading-7 whitespace-pre-wrap text-muted-foreground">{run.output}</p>}
    </div>
  );
}
