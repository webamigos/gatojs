import {
  ListExportError,
  type ExportColumn,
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
}

const HAS_FOUR_DIGIT_YEAR = /^\d{4}-/;

function plainNumber(value: number | string): string {
  const text = String(value);
  // WHY: String writes 1e21 with an exponent, which is not a decimal text.
  return typeof value === "number" && text.includes("e")
    ? value.toLocaleString("en-US", {
        useGrouping: false,
        maximumFractionDigits: 100,
      })
    : text;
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
  { yes, no }: CellTexts,
  format: Intl.DateTimeFormat,
): (row: Row) => Cell {
  const checked = <Type extends "number" | "amount" | "day" | "moment">(
    type: Type,
    value: string,
    isValid: boolean,
  ) => {
    if (!isValid) {
      throw new ListExportError(
        `The column ${column.key} has a value that is not a ${type}`,
      );
    }
    return { type, value };
  };

  switch (column.type) {
    case "text":
      return (row) => {
        const value = column.value(row);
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
        return checked("number", text, isDecimal(text));
      };
    case "amount":
      return (row) => {
        const value = column.value(row);
        return value === null
          ? null
          : checked("amount", value, isDecimal(value));
      };
    case "day":
      return (row) => {
        const value = column.value(row);
        return value === null ? null : checked("day", value, isRealDay(value));
      };
    case "moment":
      return (row) => {
        const value = column.value(row);
        if (value === null) {
          return null;
        }
        const local =
          value.getUTCFullYear() > 0 ? localTime(value, format) : "";
        return checked("moment", local, HAS_FOUR_DIGIT_YEAR.test(local));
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
