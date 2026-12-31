import { useLocale, useTranslations } from "next-intl";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";
import type { PlottedSeries } from "../plotted-series";
import { ColorMark } from "./color-mark";

interface ChartTooltipProps {
  title: string;
  index: number;
  series: readonly PlottedSeries[];
  format: ValueFormat;
}

export function ChartTooltip({
  title,
  index,
  series,
  format,
}: ChartTooltipProps) {
  const t = useTranslations("charts");
  const locale = useLocale();
  return (
    <div
      role="status"
      className="w-max max-w-[min(15rem,85cqw)] space-y-1 rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      <p className="font-medium">{title}</p>
      <ul className="space-y-0.5">
        {series.map(({ key, label, color, values }) => {
          const value = values[index];
          return (
            <li key={key} className="flex items-center gap-2">
              <ColorMark color={color} />
              <span className="line-clamp-2 min-w-0 flex-1 wrap-break-word text-muted-foreground">
                {label}
              </span>
              <span className="shrink-0 pl-2 font-medium tabular-nums">
                {value === null
                  ? t("no-data")
                  : formatValue(value, format, locale)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
