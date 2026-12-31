import { isDecimal } from "@/shared/lib/numbers";

const SIGNIFICANT_DIGITS = 15;

function withoutExponent(value: number): string {
  const [mantissa, exponent] = value
    .toExponential(SIGNIFICANT_DIGITS - 1)
    .split("e");
  const sign = mantissa.startsWith("-") ? "-" : "";
  const digits = mantissa.replace(/\D/g, "");
  const integerLength = Number(exponent) + 1;
  if (integerLength <= 0) {
    return `${sign}0.${"0".repeat(-integerLength)}${digits}`;
  }
  if (integerLength >= SIGNIFICANT_DIGITS) {
    return `${sign}${digits.padEnd(integerLength, "0")}`;
  }
  return `${sign}${digits.slice(0, integerLength)}.${digits.slice(integerLength)}`;
}

export function decimalText(value: string | number): string {
  const isValid =
    typeof value === "number" ? Number.isFinite(value) : isDecimal(value);
  if (!isValid) {
    throw new RangeError(`Not a decimal value: ${JSON.stringify(`${value}`)}`);
  }
  return typeof value === "number" ? withoutExponent(value) : value;
}

export function drawnNumber(value: string | number): number {
  return Number(decimalText(value));
}
