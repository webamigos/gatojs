import { dayToDateColumn, isCalendarDay } from "./timezone";

type DayPart = "year" | "month" | "day";

const YEAR_FIRST: DayPart[] = ["year", "month", "day"];
const MONTH_FIRST: DayPart[] = ["month", "day", "year"];
const DAY_FIRST: DayPart[] = ["day", "month", "year"];

const TYPED_DAY = /^(\d+)(?:\s*[./-]\s*|\s+)(\d+)(?:\s*[./-]\s*|\s+)(\d+)\.?$/;

function typedDayFormat(locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function orderOf(locale: string): DayPart[] {
  const [first] = typedDayFormat(locale)
    .formatToParts()
    .map(({ type }) => type);
  // WHY: Kyrgyz writes year, day, month, but a text that starts with the year is always read as
  // year, month, day.
  if (first === "year") {
    return YEAR_FIRST;
  }
  return first === "month" ? MONTH_FIRST : DAY_FIRST;
}

function reorder(values: string[], from: DayPart[], to: DayPart[]) {
  return to.map((part) => values[from.indexOf(part)]);
}

export function formatTypedDay(day: string, locale: string): string {
  const written = typedDayFormat(locale).format(dayToDateColumn(day));
  // WHY: Yoruba puts only spaces between the parts.
  const separator = /[./-]/.exec(written)?.[0] ?? "/";
  return reorder(day.split("-"), YEAR_FIRST, orderOf(locale)).join(separator);
}

export function parseTypedDay(text: string, locale: string): string | null {
  const match = TYPED_DAY.exec(text.trim());
  if (!match) {
    return null;
  }
  const order = match[1].length === 4 ? YEAR_FIRST : orderOf(locale);
  const values = match.slice(1).map((digits) => digits.padStart(2, "0"));
  const day = reorder(values, order, YEAR_FIRST).join("-");
  return isCalendarDay(day) ? day : null;
}

export function shownDay(value: string, locale: string): string {
  return isCalendarDay(value) ? formatTypedDay(value, locale) : value;
}

export function enteredDay(text: string, locale: string): string {
  return text.trim() === "" ? "" : (parseTypedDay(text, locale) ?? text);
}

export function typedDayExample(today: string, locale: string): string {
  const [year] = today.split("-");
  return formatTypedDay(`${year}-12-31`, locale);
}
