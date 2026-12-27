import { Search } from "lucide-react";

import { useT } from "@/shared/i18n/locale-store";
import { cn } from "@/shared/lib/utils";

import {
  railWheelDepth,
  railWheelY,
  tickWidthForItem,
  type MinimapItem,
} from "../lib/outline-items";

/**
 * Orca NativeChatRailWheel 구조:
 * 원통 호(HALF_ARC)에 배치된 촘촘한 2px 눈금들을 표시하고, 휠 스크롤 시 --rail-fraction으로 부드럽게 미끄러진다.
 */
export function ScrollPeekWheel({
  ticks,
  topLevel,
  expanded,
  selectedPos,
  travel,
  marksRef,
}: {
  ticks: readonly (MinimapItem | undefined)[];
  topLevel: number;
  expanded: boolean;
  selectedPos: number | null;
  travel: number;
  marksRef: React.RefObject<HTMLDivElement | null>;
}) {
  const count = ticks.length;
  if (!count) {
    return (
      <div
        aria-hidden
        className="flex h-7 flex-col items-center justify-between py-0.5 motion-safe:animate-in motion-safe:fade-in-0"
        onPointerDown={(event) => event.preventDefault()}
      >
        <span className="h-[2px] w-2 rounded-full bg-foreground/10" />
        <span className="h-[2px] w-3 rounded-full bg-foreground/20" />
        <span className="h-[2px] w-2 rounded-full bg-foreground/10" />
      </div>
    );
  }

  return (
    <div aria-hidden ref={marksRef} className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* 양 끝 바깥에 1칸씩 예비 눈금을 두어 휠 스크롤 시 끊김 없이 이어지게 한다. */}
      {Array.from({ length: count + 2 }, (_, i) => {
        const slot = i - 1;
        const item = ticks[slot];
        const depth = railWheelDepth(slot, count);
        const pitch = railWheelY(slot + 1, count) - railWheelY(slot, count);
        const center = Math.round(railWheelY(slot, count) + pitch / 2);
        const isSelected = item?.pos === selectedPos;
        const width = item
          ? tickWidthForItem(item, topLevel, expanded ? "expanded" : "idle")
          : 8;

        return (
          <span
            key={travel + slot}
            className="absolute inset-x-0 top-0 flex justify-center motion-safe:transition-[transform,opacity] motion-safe:duration-200 motion-safe:ease-out"
            style={{
              transform: `translateY(calc(${center - 1}px - var(--rail-fraction, 0) * ${pitch}px)) scaleX(${expanded ? depth : 1})`,
              opacity: !item
                ? 0
                : expanded
                  ? isSelected
                    ? 0
                    : depth ** 2 * 0.65
                  : isSelected
                    ? 0
                    : item.kind === "heading" && item.level === topLevel
                      ? 0.28
                      : 0.2,
            }}
          >
            <span
              style={{ width }}
              className="h-[2px] rounded-full bg-foreground motion-safe:transition-[width] duration-150"
            />
          </span>
        );
      })}
    </div>
  );
}

/**
 * Orca NativeChatRailControls 구조:
 * 눈금 바 바로 위에는 돋보기(검색 시작) 버튼과 위쪽 항목 개수 숫자를,
 * 눈금 바 바로 아래에는 아래쪽 항목 개수 숫자를 표시한다.
 */
export function ScrollPeekControls({
  open,
  index,
  total,
  onSearch,
}: {
  open: boolean;
  index: number;
  total: number;
  onSearch: (() => void) | undefined;
}) {
  const t = useT();
  const label = t("항목 필터");
  const above = Math.max(0, index);
  const below = Math.max(0, total - index - 1);

  return (
    <div
      inert={!open || undefined}
      className={cn(
        "pointer-events-none absolute inset-0 z-30 text-center text-[10px] leading-none text-muted-foreground tabular-nums transition-opacity duration-200 motion-reduce:transition-none",
        open ? "opacity-100" : "opacity-0",
      )}
    >
      <div className="pointer-events-auto absolute inset-x-0 bottom-full flex flex-col items-center gap-1 pb-1.5">
        {onSearch && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={label}
            title={label}
            data-testid="minimap-search-trigger"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSearch}
            className="flex size-5 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Search className="size-3.5" />
          </button>
        )}
        <span aria-hidden data-testid="minimap-count-above">
          {above}
        </span>
      </div>
      <span aria-hidden data-testid="minimap-count-below" className="absolute inset-x-0 top-full pt-1.5">
        {below}
      </span>
    </div>
  );
}
