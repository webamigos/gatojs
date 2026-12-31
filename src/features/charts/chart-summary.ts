import { compareDecimals } from "@/shared/lib/numbers";
import { decimalText } from "./decimal-text";
import type { ChartKind, ChartSeries } from "./plotted-series";
import { sumValues } from "./sum-values";

export interface DayValue {
  day: string;
  value: string | number;
  seriesLabel?: string;
}

export interface ChartSummary {
  lowest: DayValue;
  highest: DayValue;
}

function compare(left: DayValue, right: DayValue): number {
  return compareDecimals(decimalText(left.value), decimalText(right.value));
}

function sumsOfDays(
  days: readonly string[],
  series: readonly ChartSeries[],
): DayValue[] {
  return days.flatMap((day, index) => {
    const value = sumValues(series.map(({ values }) => values[index]));
    return value === null ? [] : [{ day, value }];
  });
}

function singleValues(
  days: readonly string[],
  series: readonly ChartSeries[],
): DayValue[] {
  return days.flatMap((day, index) =>
    series.flatMap(({ label, values }) => {
      const value = values[index];
      if (value === null) {
        return [];
      }
      return [
        series.length === 1
          ? { day, value }
          : { day, value, seriesLabel: label },
      ];
    }),
  );
}

export function summaryOf(
  days: readonly string[],
  series: readonly ChartSeries[],
  kind: ChartKind,
): ChartSummary | null {
  const isSummed = kind === "stacked" && series.length > 1;
  const known = isSummed
    ? sumsOfDays(days, series)
    : singleValues(days, series);
  if (known.length === 0) {
    return null;
  }
  return {
    lowest: known.reduce((lowest, one) =>
      compare(one, lowest) < 0 ? one : lowest,
    ),
    highest: known.reduce((highest, one) =>
      compare(one, highest) > 0 ? one : highest,
    ),
  };
}
