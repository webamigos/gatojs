import { dayToDateColumn } from "./timezone";

function dayText(
  day: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    timeZone: "UTC",
    ...options,
  }).format(dayToDateColumn(day));
}

export function fullDayText(day: string, locale: string): string {
  return dayText(day, locale, { dateStyle: "full" });
}

export function monthText(day: string, locale: string): string {
  return dayText(day, locale, { month: "long", year: "numeric" });
}

export function weekdayText(
  day: string,
  locale: string,
  style: "long" | "narrow",
): string {
  return dayText(day, locale, { weekday: style });
}

export function dayNumberText(day: string, locale: string): string {
  // WHY: a date format adds a sign in some languages, for example 4日 in Japanese.
  return new Intl.NumberFormat(locale).format(
    dayToDateColumn(day).getUTCDate(),
  );
}
