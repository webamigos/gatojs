import type { ChartValue } from "./contracts/chart-value";
import { drawnNumber } from "./decimal-text";

const WHOLE = 100;

function isDevelopmentOrTest(): boolean {
  return (
    process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"
  );
}

export function barShares(
  values: readonly ChartValue[],
  max?: string | number,
): number[] {
  const numbers = values.map((value) =>
    value === null ? 0 : drawnNumber(value),
  );
  const negative = numbers.find((number) => number < 0);
  if (negative !== undefined && isDevelopmentOrTest()) {
    throw new RangeError(`A bar cannot show a negative value: ${negative}`);
  }
  const longest = max === undefined ? Math.max(...numbers) : drawnNumber(max);
  return numbers.map((number) =>
    number > 0 && longest > 0 ? Math.min(WHOLE, (number / longest) * WHOLE) : 0,
  );
}
