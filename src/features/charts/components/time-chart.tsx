"use client";

import { useId, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { summaryOf, type ChartSummary } from "../chart-summary";
import "../charts.css";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";
import {
  plottedSeries,
  type ChartKind,
  type ChartSeries,
} from "../plotted-series";
import { stepLabel, stepTitle } from "../step-texts";
import type { Step } from "../steps";
import { ChartLegend } from "./chart-legend";
import { ChartTable } from "./chart-table";

export interface TimeChartProps {
  title: string;
  kind: ChartKind;
  step: Step;
  days: readonly string[];
  series: readonly ChartSeries[];
  format: ValueFormat;
  emptyText?: string;
}

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

function PlotNotLoaded() {
  return (
    <p role="alert" className="text-sm text-muted-foreground">
      {useTranslations("charts")("plot-not-loaded")}
    </p>
  );
}

// WHY: after a new version of the app an open page asks for a file that is gone; the numbers in
// the table are still good, so only the plot gives way.
const TimeChartPlot = dynamic(
  () =>
    import("./time-chart-plot").then(
      ({ TimeChartPlot: Loaded }) => Loaded,
      () => PlotNotLoaded,
    ),
  { ssr: false },
);

function toggled(keys: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(keys);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}

function Summary({
  id,
  step,
  days,
  format,
  summary: { lowest, highest },
}: Pick<TimeChartProps, "step" | "days" | "format"> & {
  id: string;
  summary: ChartSummary;
}) {
  const t = useTranslations("charts");
  const locale = useLocale();
  const text = step === "month" ? "summary-month" : "summary-day";
  return (
    <p id={id} className="sr-only">
      {t(highest.seriesLabel === undefined ? text : `${text}-lines`, {
        from: stepTitle(days[0], step, locale),
        to: stepTitle(days[days.length - 1], step, locale),
        highest: formatValue(highest.value, format, locale),
        highestDay: stepTitle(highest.day, step, locale),
        highestSeries: highest.seriesLabel ?? "",
        lowest: formatValue(lowest.value, format, locale),
        lowestDay: stepTitle(lowest.day, step, locale),
        lowestSeries: lowest.seriesLabel ?? "",
      })}
    </p>
  );
}

export function TimeChart({
  title,
  kind,
  step,
  days,
  series,
  format,
  emptyText,
}: TimeChartProps) {
  const t = useTranslations("charts");
  const locale = useLocale();
  const id = useId();
  const [chosenHiddenKeys, setHiddenKeys] = useState(NOTHING_HIDDEN);
  const [isTableOpen, setIsTableOpen] = useState(false);
  const otherLabel = t("other");
  const plotted = useMemo(
    () => plottedSeries(days, series, kind, otherLabel),
    [days, series, kind, otherLabel],
  );
  const summary = useMemo(
    () => summaryOf(days, series, kind),
    [days, series, kind],
  );
  const points = useMemo(
    () =>
      days.map((day) => ({
        label: stepLabel(day, step, locale),
        title: stepTitle(day, step, locale),
      })),
    [days, step, locale],
  );
  const hiddenKeys = useMemo(() => {
    const keys = plotted
      .map(({ key }) => key)
      .filter((key) => chosenHiddenKeys.has(key));
    return keys.length === plotted.length ? NOTHING_HIDDEN : new Set(keys);
  }, [plotted, chosenHiddenKeys]);
  const visible = useMemo(
    () => plotted.filter(({ key }) => !hiddenKeys.has(key)),
    [plotted, hiddenKeys],
  );

  const titleId = `${id}-title`;
  const heading = (
    <p id={titleId} className="text-sm font-medium wrap-anywhere">
      {title}
    </p>
  );
  if (summary === null) {
    return (
      <figure aria-labelledby={titleId} className="min-w-0 space-y-3">
        {heading}
        <p className="text-sm text-muted-foreground">
          {emptyText ?? t("no-data")}
        </p>
      </figure>
    );
  }

  const summaryId = `${id}-summary`;
  return (
    <figure
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      className="relative min-w-0 space-y-3"
    >
      {heading}
      <Summary
        id={summaryId}
        step={step}
        days={days}
        format={format}
        summary={summary}
      />
      {plotted.length > 1 && (
        <ChartLegend
          series={plotted}
          hiddenKeys={hiddenKeys}
          onToggle={(key) => setHiddenKeys(toggled(hiddenKeys, key))}
        />
      )}
      <div className="@container h-65 [&_svg]:outline-offset-4">
        <TimeChartPlot
          kind={kind}
          points={points}
          series={visible}
          format={format}
        />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={isTableOpen}
        onClick={() => setIsTableOpen(!isTableOpen)}
      >
        {t("show-table")}
      </Button>
      {isTableOpen && (
        <ChartTable
          title={title}
          step={step}
          days={days}
          series={series}
          format={format}
        />
      )}
    </figure>
  );
}
