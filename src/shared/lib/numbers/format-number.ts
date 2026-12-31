import { assertDecimal } from "./decimal";
import { writeDecimal } from "./write-decimal";

export interface CurrencyUnits {
  shown: string;
  position: "start" | "end";
  accepted: string[];
  fractionDigits: number;
}

function currencyFormat(
  currency: string,
  locale: string,
  currencyDisplay: "symbol" | "narrowSymbol",
): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay,
  });
}

function currencyText(format: Intl.NumberFormat): string {
  return format
    .formatToParts(0)
    .filter(({ type }) => type === "currency")
    .map(({ value }) => value)
    .join("");
}

function currencyPosition(format: Intl.NumberFormat): "start" | "end" {
  const types = format.formatToParts(0).map(({ type }) => type);
  return types.indexOf("currency") < types.indexOf("integer") ? "start" : "end";
}

export function currencyUnits(currency: string, locale: string): CurrencyUnits {
  const format = currencyFormat(currency, locale, "symbol");
  const shown = currencyText(format);
  const narrow = currencyText(currencyFormat(currency, locale, "narrowSymbol"));
  return {
    shown,
    position: currencyPosition(format),
    accepted: [...new Set([currency, shown, narrow])],
    fractionDigits: format.resolvedOptions().maximumFractionDigits ?? 0,
  };
}

export function formatMoney(
  amount: string,
  currency: string,
  locale: string,
): string {
  assertDecimal(amount);
  return writeDecimal(
    amount,
    locale,
    { style: "currency", currency },
    currencyUnits(currency, locale).fractionDigits,
  );
}

export function formatPercent(percent: string, locale: string): string {
  assertDecimal(percent);
  // WHY: the percent style of Intl multiplies by 100; the percent unit writes the number as it is.
  return writeDecimal(percent, locale, { style: "unit", unit: "percent" });
}

export function formatDecimal(value: string, locale: string): string {
  assertDecimal(value);
  return writeDecimal(value, locale, {});
}
