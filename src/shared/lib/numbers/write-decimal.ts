import { decimalParts } from "./decimal";

export function digitsOf(locale: string): string[] {
  const format = new Intl.NumberFormat(locale);
  return Array.from({ length: 10 }, (_, digit) => format.format(digit));
}

function inDigitsOf(locale: string, text: string): string {
  const digits = digitsOf(locale);
  return Array.from(text, (digit) => digits[Number(digit)]).join("");
}

function wholeNumber(text: string): bigint | number {
  // WHY: Intl shows a text over 308 digits as infinity, but not a BigInt. BigInt has no -0, and
  // without it -0.5 would lose its minus.
  return BigInt(text) || Number(text);
}

export function writeDecimal(
  value: string,
  locale: string,
  options: Intl.NumberFormatOptions,
  minimumFractionDigits = 0,
): string {
  const { sign, integer, fraction } = decimalParts(value);
  const shownFraction = fraction.padEnd(minimumFractionDigits, "0");
  const placesForFraction = Math.min(shownFraction.length, 1);
  // WHY: Intl rounds a fraction after 100 digits, so it only shows where the fraction stands.
  return new Intl.NumberFormat(locale, {
    ...options,
    minimumFractionDigits: placesForFraction,
    maximumFractionDigits: placesForFraction,
  })
    .formatToParts(wholeNumber(`${sign}${integer}`))
    .map((part) =>
      part.type === "fraction" ? inDigitsOf(locale, shownFraction) : part.value,
    )
    .join("");
}
