import type { ChartValue } from "./contracts/chart-value";
import { drawnNumber } from "./decimal-text";

export function sumValues(values: readonly ChartValue[]): number | null {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) {
    return null;
  }
  // WHY: drawnNumber rounds to 15 significant digits, so 0.1 + 0.2 is 0.3.
  return drawnNumber(
    known.reduce<number>((sum, value) => sum + drawnNumber(value), 0),
  );
}
