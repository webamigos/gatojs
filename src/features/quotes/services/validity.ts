import {
  calendarDayInTimeZone,
  dateColumnToDay,
  dayToDateColumn,
} from "@/shared/lib/timezone";
import { refusal, type QuoteContext } from "./quote-client";

const MAX_YEARS_AHEAD = 5;

function lastAllowedDay(today: string): string {
  const day = new Date(`${today}T00:00:00.000Z`);
  day.setUTCFullYear(day.getUTCFullYear() + MAX_YEARS_AHEAD);
  return day.toISOString().slice(0, today.length);
}

export function assertValidUntil(
  { timezone }: Pick<QuoteContext, "timezone">,
  validUntil: string,
): void {
  if (
    validUntil > lastAllowedDay(calendarDayInTimeZone(new Date(), timezone))
  ) {
    throw refusal("core.invalid-input");
  }
}

export function usualLastDay(
  { timezone }: Pick<QuoteContext, "timezone">,
  validForDays: number,
): string {
  const day = dayToDateColumn(calendarDayInTimeZone(new Date(), timezone));
  day.setUTCDate(day.getUTCDate() + validForDays);
  return dateColumnToDay(day);
}
