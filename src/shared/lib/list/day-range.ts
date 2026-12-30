import type { DayRange } from "@/shared/lib/timezone";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { valueOrUndefined } from "./list-params";

export type { DayRange };

export interface DayRangeKeys {
  from: string;
  to: string;
}

export function readDayRange(
  raw: Record<string, unknown>,
  keys: DayRangeKeys = { from: "from", to: "to" },
): DayRange {
  return {
    from: valueOrUndefined(calendarDaySchema, raw[keys.from]),
    to: valueOrUndefined(calendarDaySchema, raw[keys.to]),
  };
}
