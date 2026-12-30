import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { valueOrUndefined } from "./list-params";

export interface DayRangeKeys {
  from: string;
  to: string;
}

export function readDayRange(
  raw: Record<string, unknown>,
  keys: DayRangeKeys = { from: "from", to: "to" },
): { from: string | undefined; to: string | undefined } {
  return {
    from: valueOrUndefined(calendarDaySchema, raw[keys.from]),
    to: valueOrUndefined(calendarDaySchema, raw[keys.to]),
  };
}
