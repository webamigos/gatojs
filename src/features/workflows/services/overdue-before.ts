import { dayNumber, startOfDayNumber } from "./local-days";

export function overdueBefore(days: number, now: Date, timezone: string): Date {
  return startOfDayNumber(dayNumber(now, timezone) - days, timezone);
}
