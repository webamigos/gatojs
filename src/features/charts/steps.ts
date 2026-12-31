import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";
import { addDays, daysOf, type Period } from "./calendar-days";

export type Step = "day" | "week" | "month";

const DAYS_IN_WEEK = 7;
const DAYS_FROM_MONDAY_TO_SUNDAY = 6;

function mondayOf(day: string): string {
  const date = dayToDateColumn(day);
  const daysAfterMonday =
    (date.getUTCDay() + DAYS_FROM_MONDAY_TO_SUNDAY) % DAYS_IN_WEEK;
  return dateColumnToDay(addDays(date, -daysAfterMonday));
}

function firstDayOfStep(day: string, step: Step): string {
  switch (step) {
    case "day":
      return day;
    case "week":
      return mondayOf(day);
    case "month":
      return `${day.slice(0, "YYYY-MM".length)}-01`;
  }
}

export function stepsOf(range: Period, step: Step): string[] {
  return [...new Set(daysOf(range).map((day) => firstDayOfStep(day, step)))];
}
