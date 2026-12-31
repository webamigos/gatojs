import type { ChartValue } from "./contracts/chart-value";
import { drawnNumber } from "./decimal-text";
import type { PlottedSeries } from "./plotted-series";

export interface PlotRow {
  index: number;
  values: Record<string, number | null>;
  topColor: string | undefined;
  bottomColor: string | undefined;
}

export function plotRows(
  length: number,
  series: readonly PlottedSeries[],
): PlotRow[] {
  return Array.from({ length }, (_, index) => {
    const drawn = series.map(({ color, values }) => {
      const value = values[index];
      return { color, value: value === null ? null : drawnNumber(value) };
    });
    return {
      index,
      values: Object.fromEntries(
        drawn.map(({ color, value }) => [color, value]),
      ),
      topColor: drawn.findLast(({ value }) => (value ?? 0) > 0)?.color,
      bottomColor: drawn.findLast(({ value }) => (value ?? 0) < 0)?.color,
    };
  });
}

export function rowKey(color: string): string {
  // WHY: the library reads a dot in a key as a path, so the key of a series, such as "gpt-4.1",
  // would find nothing. Every plotted series has its own color.
  return `values.${color}`;
}

export function isLoneValue(
  values: readonly ChartValue[],
  index: number,
): boolean {
  const before = values[index - 1] ?? null;
  const after = values[index + 1] ?? null;
  return values[index] !== null && before === null && after === null;
}
