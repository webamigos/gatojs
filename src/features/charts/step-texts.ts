import { dayToDateColumn, formatCalendarDay } from "@/shared/lib/timezone";
import type { Step } from "./steps";

function dateText(
  day: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    timeZone: "UTC",
    month: "short",
    ...options,
  }).format(dayToDateColumn(day));
}

export function stepTitle(day: string, step: Step, locale: string): string {
  return step === "month"
    ? dateText(day, locale, { year: "numeric" })
    : formatCalendarDay(day, locale);
}

export function stepLabel(day: string, step: Step, locale: string): string {
  return step === "month"
    ? stepTitle(day, step, locale)
    : dateText(day, locale, { day: "numeric" });
}
