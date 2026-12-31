import { compareDecimals } from "@/shared/lib/numbers";
import { decimalText } from "./decimal-text";
import type { ChartSeries } from "./plotted-series";
import { sumValues } from "./sum-values";

export interface DayValue {
  day: string;
  value: string | number;
}

export interface ChartSummary {
  lowest: DayValue;
  highest: DayValue;
}

function compare(left: DayValue, right: DayValue): number {
  return compareDecimals(decimalText(left.value), decimalText(right.value));
}

export function summaryOf(
  days: readonly string[],
  series: readonly ChartSeries[],
): ChartSummary | null {
  const known = days.flatMap((day, index): DayValue[] => {
    const values = series.map((one) => one.values[index]);
    const value = values.length === 1 ? values[0] : sumValues(values);
    return value === null ? [] : [{ day, value }];
  });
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
