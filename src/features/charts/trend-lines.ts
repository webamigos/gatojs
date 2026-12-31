import type { ChartValue } from "./contracts/chart-value";
import { drawnNumber } from "./decimal-text";

export const TREND_WIDTH = 100;
export const TREND_HEIGHT = 32;
const MARGIN = 2;

function rounded(coordinate: number): number {
  return Number(coordinate.toFixed(2));
}

function heightOf(value: number, lowest: number, highest: number): number {
  if (lowest === highest) {
    return TREND_HEIGHT / 2;
  }
  const share = (highest - value) / (highest - lowest);
  return MARGIN + share * (TREND_HEIGHT - 2 * MARGIN);
}

function asPolyline(points: readonly string[]): string {
  // WHY: a line of one point has no length and draws nothing; twice the same point with round
  // ends is a dot.
  return (points.length === 1 ? [points[0], points[0]] : points).join(" ");
}

export function trendLines(trend: readonly ChartValue[]): string[] {
  const values = trend.map((value) =>
    value === null ? null : drawnNumber(value),
  );
  const known = values.filter((value) => value !== null);
  if (known.length < 2) {
    return [];
  }
  const lowest = Math.min(...known);
  const highest = Math.max(...known);
  const step = TREND_WIDTH / (values.length - 1);
  const lines: string[][] = [[]];
  values.forEach((value, index) => {
    if (value === null) {
      lines.push([]);
      return;
    }
    const x = rounded(index * step);
    const y = rounded(heightOf(value, lowest, highest));
    lines[lines.length - 1].push(`${x},${y}`);
  });
  return lines.filter((points) => points.length > 0).map(asPolyline);
}
