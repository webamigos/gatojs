import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";
import { addDays, isTooLong, type Period } from "./calendar-days";
import type { PeriodChoice } from "./contracts/period-choice";
import {
  ownRangeSchema,
  readyPeriodSchema,
} from "./contracts/period-choice.schemas";

export type { PeriodChoice };

export type ChosenPeriod = Period & { choice: PeriodChoice };

type ReadyChoice = Exclude<PeriodChoice, "custom">;

function lastDays(today: string, count: number): string {
  return dateColumnToDay(addDays(dayToDateColumn(today), 1 - count));
}

function startOf(choice: ReadyChoice, today: string): string {
  switch (choice) {
    case "7d":
      return lastDays(today, 7);
    case "30d":
      return lastDays(today, 30);
    case "90d":
      return lastDays(today, 90);
    case "month":
      return `${today.slice(0, "YYYY-MM".length)}-01`;
    case "year":
      return `${today.slice(0, "YYYY".length)}-01-01`;
  }
}

function isAllowed(range: Period): boolean {
  return range.from <= range.to && !isTooLong(range);
}

export function readChosenPeriod(
  input: unknown,
  today: string,
  fallback: ReadyChoice = "30d",
): ChosenPeriod {
  const ownRange = ownRangeSchema.safeParse(input);
  if (ownRange.success && isAllowed(ownRange.data)) {
    const { from, to } = ownRange.data;
    return { choice: "custom", from, to };
  }
  const ready = readyPeriodSchema.safeParse(input);
  const choice = ready.success ? ready.data.period : fallback;
  return { choice, from: startOf(choice, today), to: today };
}
