import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { changeBetween } from "../change";
import type { ChartValue } from "../contracts/chart-value";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";
import { StatChange, type GoodDirection } from "./stat-change";
import { TrendLine } from "./trend-line";

export interface StatTileProps {
  label: string;
  value: ChartValue;
  previous?: ChartValue;
  format: ValueFormat;
  goodDirection?: GoodDirection;
  trend?: readonly ChartValue[];
  hint?: string;
}

export function StatTile({
  label,
  value,
  previous,
  format,
  goodDirection = "none",
  trend = [],
  hint,
}: StatTileProps) {
  const t = useTranslations("charts");
  const locale = useLocale();

  return (
    <Card>
      <CardContent className="space-y-1">
        <dl className="@container space-y-1">
          <dt className="text-sm wrap-anywhere text-muted-foreground">
            {label}
          </dt>
          {value === null ? (
            <dd className="text-2xl text-muted-foreground">{t("no-data")}</dd>
          ) : (
            <dd className="text-[clamp(1rem,14cqi,1.5rem)]/8 font-semibold wrap-anywhere">
              {formatValue(value, format, locale)}
            </dd>
          )}
        </dl>
        {previous !== undefined && (
          <StatChange
            change={changeBetween(value, previous)}
            goodDirection={goodDirection}
          />
        )}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        <TrendLine trend={trend} />
      </CardContent>
    </Card>
  );
}
