import type { ChartValue } from "./contracts/chart-value";
import { isDevelopmentOrTest } from "./environment";
import { sumValues } from "./sum-values";

export type ChartKind = "line" | "stacked";

export type ChartColor = 1 | 2 | 3 | 4 | 5 | 6;

export interface ChartSeries {
  key: string;
  label: string;
  values: readonly ChartValue[];
  color?: ChartColor;
}

export interface PlottedSeries extends Omit<ChartSeries, "color"> {
  color: string;
}

const COLORS: readonly ChartColor[] = [1, 2, 3, 4, 5, 6];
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

function withColors(series: readonly ChartSeries[]): PlottedSeries[] {
  const owners = new Map<ChartColor, string>();
  for (const { key, color } of series) {
    if (color === undefined) {
      continue;
    }
    const owner = owners.get(color);
    if (owner !== undefined) {
      throw new RangeError(
        `The series ${owner} and ${key} have the same color: ${color}`,
      );
    }
    owners.set(color, key);
  }
  const free = COLORS.filter((color) => !owners.has(color)).values();
  return series.map((one) => ({
    ...one,
    color: `--chart-${one.color ?? free.next().value}`,
  }));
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
  const plotted = withColors(series.slice(0, COLORS.length));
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
