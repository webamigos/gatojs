import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";

export interface Period {
  from: string;
  to: string;
}

export const MAX_DAYS = 1100;
const DAY_MS = 24 * 60 * 60 * 1000;

export function readPeriod({ from, to }: Period): { start: Date; end: Date } {
  const start = dayToDateColumn(from);
  const end = dayToDateColumn(to);
  if (end < start) {
    throw new RangeError(`The period ends before it starts: ${from}, ${to}`);
  }
  return { start, end };
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function countDays(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / DAY_MS + 1;
}

export function isTooLong(range: Period): boolean {
  const { start, end } = readPeriod(range);
  return countDays(start, end) > MAX_DAYS;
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
