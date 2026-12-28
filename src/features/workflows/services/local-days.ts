import {
  calendarDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dayNumber(date: Date, timezone: string): number {
  return Date.parse(calendarDayInTimeZone(date, timezone)) / DAY_MS;
}

export function startOfDayNumber(day: number, timezone: string): Date {
  const calendarDay = calendarDayInTimeZone(new Date(day * DAY_MS), "UTC");
  return startOfDayInTimeZone(calendarDay, timezone);
}
