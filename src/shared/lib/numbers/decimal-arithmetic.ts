import {
  assertDecimal,
  fractionLength,
  normalizeDecimal,
  scaledToInteger,
} from "./decimal";

const MAX_DIGITS = 20;
const TEN = BigInt(10);
const TWO = BigInt(2);
const ZERO = BigInt(0);
const PERCENT_DIGITS = 2;

interface Scaled {
  units: bigint;
  digits: number;
}

function scaled(value: string): Scaled {
  assertDecimal(value);
  const digits = fractionLength(value);
  return { units: scaledToInteger(value, digits), digits };
}

function decimalText({ units, digits }: Scaled): string {
  const text = `${units}`.replace(
    /\d/,
    (first) => `${"0".repeat(digits)}${first}`,
  );
  const point = text.length - digits;
  return normalizeDecimal(`${text.slice(0, point)}.${text.slice(point)}`);
}

function assertDigits(digits: number): void {
  if (!Number.isInteger(digits) || digits < 0 || digits > MAX_DIGITS) {
    throw new RangeError(
      `Digits must be a whole number from 0 to ${MAX_DIGITS}: ${digits}`,
    );
  }
}

function dividedHalfAwayFromZero(dividend: bigint, divisor: bigint): bigint {
  const halves = (dividend * TWO) / divisor;
  return halves - halves / TWO;
}

export function addDecimals(...values: string[]): string {
  const parts = values.map(scaled);
  const digits = Math.max(0, ...parts.map((part) => part.digits));
  return decimalText({
    units: parts.reduce(
      (sum, part) => sum + part.units * TEN ** BigInt(digits - part.digits),
      ZERO,
    ),
    digits,
  });
}

export function subtractDecimals(a: string, b: string): string {
  return addDecimals(a, multiplyDecimals(b, "-1"));
}

export function multiplyDecimals(a: string, b: string): string {
  const left = scaled(a);
  const right = scaled(b);
  return decimalText({
    units: left.units * right.units,
    digits: left.digits + right.digits,
  });
}

export function percentOf(amount: string, percent: string): string {
  const { units, digits } = scaled(multiplyDecimals(amount, percent));
  return decimalText({ units, digits: digits + PERCENT_DIGITS });
}

export function divideDecimals(a: string, b: string, digits: number): string {
  const left = scaled(a);
  const right = scaled(b);
  assertDigits(digits);
  return decimalText({
    units: dividedHalfAwayFromZero(
      left.units * TEN ** BigInt(right.digits + digits),
      right.units * TEN ** BigInt(left.digits),
    ),
    digits,
  });
}

export function roundDecimal(value: string, digits: number): string {
  return divideDecimals(value, "1", digits);
}
