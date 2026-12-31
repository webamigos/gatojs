import { useId } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/shared/lib/utils";
import type { PlottedSeries } from "../plotted-series";
import { ColorMark } from "./color-mark";

interface ChartLegendProps {
  series: readonly PlottedSeries[];
  hiddenKeys: ReadonlySet<string>;
  onToggle: (key: string) => void;
}

export function ChartLegend({
  series,
  hiddenKeys,
  onToggle,
}: ChartLegendProps) {
  const t = useTranslations("charts");
  const reasonId = useId();
  const isOneVisible = series.length - hiddenKeys.size === 1;

  return (
    <div className="-mx-1.5 flex flex-wrap gap-x-1">
      {series.map(({ key, label, color }) => {
        const isVisible = !hiddenKeys.has(key);
        const isLast = isVisible && isOneVisible;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={isVisible}
            aria-disabled={isLast}
            aria-describedby={isLast ? reasonId : undefined}
            onClick={isLast ? undefined : () => onToggle(key)}
            className={cn(
              "flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10",
              isLast ? "cursor-default" : "cursor-pointer hover:bg-muted",
              !isVisible && "text-muted-foreground line-through",
            )}
          >
            <ColorMark color={color} isHollow={!isVisible} />
            <span className="min-w-0 wrap-anywhere">{label}</span>
          </button>
        );
      })}
      {isOneVisible && (
        <span id={reasonId} hidden>
          {t("last-visible-series")}
        </span>
      )}
    </div>
  );
}
