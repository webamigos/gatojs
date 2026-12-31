import type { ValueFormat } from "./contracts/value-format";

const SIGNIFICANT_DIGITS = 3;

function styleOf(format: ValueFormat): Intl.NumberFormatOptions {
  switch (format.kind) {
    case "money":
      return { style: "currency", currency: format.currency };
    case "percent":
      return { style: "unit", unit: "percent" };
    case "number":
      return {};
  }
}

export function axisValueFormatter(
  format: ValueFormat,
  locale: string,
): (value: number) => string {
  const compact = new Intl.NumberFormat(locale, {
    ...styleOf(format),
    notation: "compact",
    maximumSignificantDigits: SIGNIFICANT_DIGITS,
  });
  return (value) => compact.format(value);
}
