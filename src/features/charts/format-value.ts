import {
  formatDecimal,
  formatMoney,
  formatPercent,
} from "@/shared/lib/numbers";
import type { ValueFormat } from "./contracts/value-format";
import { decimalText } from "./decimal-text";

const NO_BREAK_SPACE = "\u00a0";

export function formatValue(
  value: string | number,
  format: ValueFormat,
  locale: string,
): string {
  const decimal = decimalText(value);
  switch (format.kind) {
    case "money":
      return formatMoney(decimal, format.currency, locale);
    case "percent":
      return formatPercent(decimal, locale);
    case "number": {
      const number = formatDecimal(decimal, locale);
      return format.unit ? `${number}${NO_BREAK_SPACE}${format.unit}` : number;
    }
  }
}
