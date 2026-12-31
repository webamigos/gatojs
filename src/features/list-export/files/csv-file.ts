import type { Cell } from "./export-cells";
import { shownMoment } from "./shown-moment";

const BYTE_ORDER_MARK = "\uFEFF";
const LINE_END = "\r\n";
const COULD_BE_A_FORMULA = /^\s*[=+\-@＝＋－＠]|^ *[\t\r\n]/;
const PLACES_OF_AN_AMOUNT = 2;

interface CsvSigns {
  separator: "," | ";";
  decimal: "." | ",";
}

function signsOf(locale: string): CsvSigns {
  const hasPoint = new Intl.NumberFormat(locale)
    .formatToParts(0.5)
    .some(({ type, value }) => type === "decimal" && value === ".");
  // WHY: Excel splits a CSV by the separator of the language of the computer, and languages with a
  // decimal comma use a semicolon.
  return hasPoint
    ? { separator: ",", decimal: "." }
    : { separator: ";", decimal: "," };
}

function quoted(text: string, separator: string): string {
  return [separator, '"', "\r", "\n"].some((sign) => text.includes(sign))
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

function textField(text: string, { separator }: CsvSigns): string {
  return quoted(COULD_BE_A_FORMULA.test(text) ? `'${text}` : text, separator);
}

function amountField(amount: string, { decimal }: CsvSigns): string {
  const [integer, fraction = ""] = amount.split(".");
  return `${integer}${decimal}${fraction.padEnd(PLACES_OF_AN_AMOUNT, "0")}`;
}

function field(cell: Cell, signs: CsvSigns): string {
  switch (cell?.type) {
    case undefined:
      return "";
    case "text":
      return textField(cell.value, signs);
    case "number":
      return cell.value.replace(".", signs.decimal);
    case "amount":
      return amountField(cell.value, signs);
    case "day":
      return cell.value;
    case "moment":
      return shownMoment(cell.value);
  }
}

export function csvFile(
  headers: readonly string[],
  rows: readonly Cell[][],
  locale: string,
): Uint8Array {
  const signs = signsOf(locale);
  const lines = [
    headers.map((header) => textField(header, signs)),
    ...rows.map((row) => row.map((cell) => field(cell, signs))),
  ].map((fields) => `${fields.join(signs.separator)}${LINE_END}`);
  return new TextEncoder().encode(`${BYTE_ORDER_MARK}${lines.join("")}`);
}
