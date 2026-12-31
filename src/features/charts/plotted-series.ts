import type { ChartValue } from "./contracts/chart-value";
import { isDevelopmentOrTest } from "./environment";
import { sumValues } from "./sum-values";

export type ChartKind = "line" | "stacked";

export interface ChartSeries {
  key: string;
  label: string;
  values: readonly ChartValue[];
}

export interface PlottedSeries extends ChartSeries {
  color: string;
}

const COLORS = [
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--chart-6",
];
const OTHER_COLOR = "--chart-other";

function assertSeries(
  days: readonly string[],
  series: readonly ChartSeries[],
): void {
  const keys = new Set<string>();
  for (const { key, values } of series) {
    if (keys.has(key)) {
      throw new RangeError(`Two series have the same key: ${key}`);
    }
    if (values.length !== days.length) {
      throw new RangeError(
        `The series ${key} has ${values.length} values for ${days.length} days`,
      );
    }
    keys.add(key);
  }
}

function freeKey(series: readonly ChartSeries[]): string {
  const taken = new Set(series.map(({ key }) => key));
  let key = "other";
  while (taken.has(key)) {
    key = `${key}-`;
  }
  return key;
}

export function plottedSeries(
  days: readonly string[],
  series: readonly ChartSeries[],
  kind: ChartKind,
  otherLabel: string,
): PlottedSeries[] {
  assertSeries(days, series);
  const plotted = series
    .slice(0, COLORS.length)
    .map((one, index) => ({ ...one, color: COLORS[index] }));
  const rest = series.slice(COLORS.length);
  if (rest.length === 0) {
    return plotted;
  }
  if (kind === "line") {
    if (isDevelopmentOrTest()) {
      throw new RangeError(
        `A line chart has at most ${COLORS.length} series: ${series.length}`,
      );
    }
    return plotted;
  }
  const other: PlottedSeries = {
    key: freeKey(series),
    label: otherLabel,
    values: days.map((_, index) =>
      sumValues(rest.map(({ values }) => values[index])),
    ),
    color: OTHER_COLOR,
  };
  return [...plotted, other];
}
