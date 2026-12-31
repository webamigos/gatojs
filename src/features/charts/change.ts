import { decimalParts } from "@/shared/lib/numbers/decimal";
import type { ChartValue } from "./contracts/chart-value";
import { decimalText } from "./decimal-text";

export type Change =
  | { kind: "none" }
  | { kind: "same" }
  | { kind: "up" | "down"; percent: string };

const ZERO = BigInt(0);
const TWO = BigInt(2);
const TENTHS_IN_ONE = BigInt(10);
const TENTHS_OF_PERCENT_IN_WHOLE = BigInt(1000);

function absolute(value: bigint): bigint {
  return value < ZERO ? -value : value;
}

function onOneScale(first: string, second: string): [bigint, bigint] {
  const parts = [decimalParts(first), decimalParts(second)];
  const fractionDigits = Math.max(
    ...parts.map(({ fraction }) => fraction.length),
  );
  const [firstInteger, secondInteger] = parts.map(
    ({ sign, integer, fraction }) =>
      BigInt(`${sign}${integer}${fraction.padEnd(fractionDigits, "0")}`),
  );
  return [firstInteger, secondInteger];
}

function roundedRatio(dividend: bigint, divisor: bigint): bigint {
  return (TWO * dividend + divisor) / (TWO * divisor);
}

function tenthsAsText(tenths: bigint): string {
  const rest = tenths % TENTHS_IN_ONE;
  const whole = `${tenths / TENTHS_IN_ONE}`;
  return rest === ZERO ? whole : `${whole}.${rest}`;
}

export function changeBetween(
  current: ChartValue,
  previous: ChartValue,
): Change {
  if (current === null || previous === null) {
    return { kind: "none" };
  }
  const [now, before] = onOneScale(decimalText(current), decimalText(previous));
  if (before === ZERO) {
    return { kind: "none" };
  }
  const tenthsOfPercent = roundedRatio(
    absolute(now - before) * TENTHS_OF_PERCENT_IN_WHOLE,
    absolute(before),
  );
  if (tenthsOfPercent === ZERO) {
    return { kind: "same" };
  }
  return {
    kind: now > before ? "up" : "down",
    percent: tenthsAsText(tenthsOfPercent),
  };
}
