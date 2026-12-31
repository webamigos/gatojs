import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";
import type { ChartValue } from "./contracts/chart-value";

export interface Period {
  from: string;
  to: string;
}

export interface FillDaysOptions<Row> {
  day: (row: Row) => string;
  value: (row: Row) => ChartValue;
  missing: 0 | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 1100;
const LONGEST_MONTH = 31;

function readPeriod({ from, to }: Period): { start: Date; end: Date } {
  const start = dayToDateColumn(from);
  const end = dayToDateColumn(to);
  if (end < start) {
    throw new RangeError(`The period ends before it starts: ${from}, ${to}`);
  }
  return { start, end };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function countDays(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / DAY_MS + 1;
}

function lastDateOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function endsItsMonth(day: Date): boolean {
  return addDays(day, 1).getUTCDate() === 1;
}

function monthsBack(start: Date, end: Date): 0 | 1 | 12 {
  const isOneYear = start.getUTCFullYear() === end.getUTCFullYear();
  if (start.getUTCDate() !== 1 || !isOneYear) {
    return 0;
  }
  if (start.getUTCMonth() === end.getUTCMonth()) {
    return 1;
  }
  return start.getUTCMonth() === 0 ? 12 : 0;
}

function dateMonthsBefore(day: Date, months: number, date: number): Date {
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth() - months;
  return new Date(
    Date.UTC(year, month, Math.min(date, lastDateOfMonth(year, month))),
  );
}

export function previousPeriod(range: Period): Period {
  const { start, end } = readPeriod(range);
  const months = monthsBack(start, end);
  if (months === 0) {
    return {
      from: dateColumnToDay(addDays(start, -countDays(start, end))),
      to: dateColumnToDay(addDays(start, -1)),
    };
  }
  const isWholeMonth = months === 1 && endsItsMonth(end);
  const lastDate = isWholeMonth ? LONGEST_MONTH : end.getUTCDate();
  return {
    from: dateColumnToDay(dateMonthsBefore(start, months, 1)),
    to: dateColumnToDay(dateMonthsBefore(end, months, lastDate)),
  };
}

export function daysOf(range: Period): string[] {
  const { start, end } = readPeriod(range);
  const length = countDays(start, end);
  if (length > MAX_DAYS) {
    throw new RangeError(`A period has at most ${MAX_DAYS} days: ${length}`);
  }
  return Array.from({ length }, (_, index) =>
    dateColumnToDay(addDays(start, index)),
  );
}

export function fillDays<Row>(
  range: Period,
  rows: readonly Row[],
  { day, value, missing }: FillDaysOptions<Row>,
): ChartValue[] {
  const days = daysOf(range);
  const daysInRange = new Set(days);
  const values = new Map<string, ChartValue>();
  for (const row of rows) {
    const dayOfRow = day(row);
    if (!daysInRange.has(dayOfRow)) {
      throw new RangeError(`A row is outside the period: ${dayOfRow}`);
    }
    if (values.has(dayOfRow)) {
      throw new RangeError(`Two rows have the same day: ${dayOfRow}`);
    }
    values.set(dayOfRow, value(row));
  }
  return days.map((one) => {
    const found = values.get(one);
    return found === undefined ? missing : found;
  });
}
