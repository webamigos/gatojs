import {
  ListExportError,
  type ExportColumn,
  type ExportTexts,
} from "@/shared/lib/list/list-export";
import { isDecimal } from "@/shared/lib/numbers";

export type Cell =
  | { type: "text"; value: string }
  | { type: "number" | "amount"; value: string }
  | { type: "day"; value: string }
  | { type: "moment"; value: string }
  | null;

export interface CellTexts {
  timezone: string;
  yes: string;
  no: string;
  texts: ExportTexts;
}

const HAS_FOUR_DIGIT_YEAR = /^\d{4}-/;

// WHY: String writes 1e21 with an exponent, which is not a decimal text.
const ALL_DIGITS = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: 100,
  signDisplay: "negative",
});

function plainNumber(value: number | string): string {
  return typeof value === "number" ? ALL_DIGITS.format(value) : value;
}

function localTimeFormat(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

function localTime(moment: Date, format: Intl.DateTimeFormat): string {
  const parts = Object.fromEntries(
    format.formatToParts(moment).map(({ type, value }) => [type, value]),
  );
  const day = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
  return `${day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

// WHY: isCalendarDay guards forms and refuses the years 1 to 99. Here the day is already saved,
// and one typing mistake such as 0026-05-01 must not stop the whole file.
function isRealDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

function cellReader<Row>(
  column: ExportColumn<Row>,
  { yes, no, texts }: CellTexts,
  format: Intl.DateTimeFormat,
): (row: Row) => Cell {
  const refuseUnless = (isValid: boolean) => {
    if (!isValid) {
      throw new ListExportError(
        `The column ${column.key} has a value that is not a ${column.type}`,
      );
    }
  };

  switch (column.type) {
    case "text":
      return (row) => {
        const value = column.value(row, texts);
        return value === null ? null : { type: "text", value };
      };
    case "yes-no":
      return (row) => {
        const value = column.value(row);
        return value === null
          ? null
          : { type: "text", value: value ? yes : no };
      };
    case "number":
      return (row) => {
        const value = column.value(row);
        if (value === null) {
          return null;
        }
        const text = plainNumber(value);
        refuseUnless(isDecimal(text));
        return { type: "number", value: text };
      };
    case "amount":
      return (row) => {
        const value = column.value(row);
        if (value === null) {
          return null;
        }
        refuseUnless(isDecimal(value));
        return { type: "amount", value };
      };
    case "day":
      return (row) => {
        const value = column.value(row);
        if (value === null) {
          return null;
        }
        refuseUnless(isRealDay(value));
        return { type: "day", value };
      };
    case "moment":
      return (row) => {
        const value = column.value(row);
        if (value === null) {
          return null;
        }
        refuseUnless(value.getUTCFullYear() > 0);
        const local = localTime(value, format);
        refuseUnless(HAS_FOUR_DIGIT_YEAR.test(local));
        return { type: "moment", value: local };
      };
  }
}

export function exportCells<Row>(
  rows: readonly Row[],
  columns: readonly ExportColumn<Row>[],
  texts: CellTexts,
): Cell[][] {
  const format = localTimeFormat(texts.timezone);
  const readers = columns.map((column) => cellReader(column, texts, format));
  return rows.map((row) => readers.map((read) => read(row)));
}
