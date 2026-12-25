import { isCalendarDay } from "@/shared/lib/timezone";
import {
  fiscalYearOf,
  fourDigitYear,
  periodOf,
  yearAndMonthOf,
  type NumberingPeriod,
} from "./period";

const DATE_TOKEN_DIGITS = { MM: 2, YYYY: 4, YY: 2, FY: 4, FYE: 4 } as const;

type DateToken = keyof typeof DATE_TOKEN_DIGITS;
type Token = "n" | DateToken;

interface TokenPart {
  token: Token;
  minDigits: number;
  maxDigits: number;
}

export type NumberPart = string | TokenPart;

export interface NumberFormat extends NumberingPeriod {
  readonly key: string;
  readonly parts: readonly NumberPart[];
  readonly pattern: RegExp;
}

export const MAX_NUMBER_LENGTH = 64;
const MAX_COUNTER_DIGITS = 9;
export const MAX_COUNTER_VALUE = 10 ** MAX_COUNTER_DIGITS - 1;
const CENTURY = 2000;
const BRACED = /(\{[^{}]*\})/;
const COUNTER = /\{n(?::([1-9]))?\}/;

function isDateToken(name: string): name is DateToken {
  return Object.hasOwn(DATE_TOKEN_DIGITS, name);
}

function readPart(text: string): NumberPart {
  const counter = COUNTER.exec(text);
  if (counter) {
    return {
      token: "n",
      minDigits: Number(counter[1] ?? 1),
      maxDigits: MAX_COUNTER_DIGITS,
    };
  }
  const name = text.slice(1, -1);
  if (text === `{${name}}` && isDateToken(name)) {
    const digits = DATE_TOKEN_DIGITS[name];
    return { token: name, minDigits: digits, maxDigits: digits };
  }
  return text;
}

export function readFormat(format: string): NumberPart[] {
  return format.split(BRACED).map(readPart);
}

export function unknownToken(format: string): string | undefined {
  return format
    .split(BRACED)
    .find((text) => /[{}]/.test(text) && typeof readPart(text) === "string");
}

export function tokensOf(parts: readonly NumberPart[]): Token[] {
  return parts.flatMap((part) => (typeof part === "string" ? [] : part.token));
}

export function longestNumber(parts: readonly NumberPart[]): number {
  return parts.reduce(
    (length, part) =>
      length + (typeof part === "string" ? part.length : part.maxDigits),
    0,
  );
}

export function numberPattern(parts: readonly NumberPart[]): RegExp {
  const source = parts.map((part) =>
    typeof part === "string"
      ? part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
      : `([0-9]{${part.minDigits},${part.maxDigits}})`,
  );
  return new RegExp(`^${source.join("")}$`);
}

function yearsUntilEnd({ yearStartsIn }: NumberFormat): number {
  return yearStartsIn === 1 ? 0 : 1;
}

function writeNumber(
  numbering: NumberFormat,
  value: number,
  day: string,
): string | null {
  const { year, month } = yearAndMonthOf(day);
  const fiscalYear = fiscalYearOf(numbering, day);
  const values: Record<Token, number> = {
    n: value,
    MM: month,
    YYYY: year,
    YY: year - CENTURY,
    FY: fiscalYear,
    FYE: fiscalYear + yearsUntilEnd(numbering),
  };
  const fits = numbering.parts.every(
    (part) =>
      typeof part === "string" ||
      (values[part.token] >= 0 && values[part.token] < 10 ** part.maxDigits),
  );
  if (!fits || !Number.isInteger(value) || value === 0) {
    return null;
  }
  return numbering.parts
    .map((part) =>
      typeof part === "string"
        ? part
        : String(values[part.token]).padStart(part.minDigits, "0"),
    )
    .join("");
}

export function renderNumber(
  numbering: NumberFormat,
  { value, day }: { value: number; day: string },
): string {
  const text = writeNumber(numbering, value, day);
  if (text === null) {
    throw new RangeError(
      `numbering ${numbering.key}: the format cannot hold the value ${value} on ${day}`,
    );
  }
  return text;
}

function firstDayWith(
  numbering: NumberFormat,
  read: Partial<Record<Token, number>>,
): string {
  const { yearStartsIn } = numbering;
  const lastYear = read.FYE ?? CENTURY;
  const fiscalYear = read.FY ?? lastYear - yearsUntilEnd(numbering);
  const calendarYear =
    read.YYYY ?? (read.YY === undefined ? undefined : CENTURY + read.YY);
  const isAfterNewYear = (calendarYear ?? fiscalYear) > fiscalYear;
  const month = read.MM ?? (isAfterNewYear ? 1 : yearStartsIn);
  const year = calendarYear ?? fiscalYear + (month < yearStartsIn ? 1 : 0);
  return `${fourDigitYear(year)}-${String(month).padStart(2, "0")}-01`;
}

export function parseNumber(
  numbering: NumberFormat,
  text: string,
): { value: number; period: string } | null {
  const digits = numbering.pattern.exec(text)?.slice(1);
  if (!digits) {
    return null;
  }
  const read: Partial<Record<Token, number>> = Object.fromEntries(
    tokensOf(numbering.parts).map((token, index) => [
      token,
      Number(digits[index]),
    ]),
  );
  const value = Number(read.n);
  const day = firstDayWith(numbering, read);
  // WHY: writing the number again refuses extra zeros and dates that contradict each other.
  if (!isCalendarDay(day) || writeNumber(numbering, value, day) !== text) {
    return null;
  }
  return { value, period: periodOf(numbering, day) };
}
