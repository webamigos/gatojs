import {
  endOfDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";

const LAST_STORABLE_YEAR = 9999;

interface DayRange {
  from?: string;
  to?: string;
}

function endOfRange(day: string, timeZone: string): Date | undefined {
  const end = endOfDayInTimeZone(day, timeZone);
  // WHY: Prisma sends a five-digit year in a form Postgres rejects, and no row
  // is that late, so such a range has no upper bound.
  return end.getUTCFullYear() > LAST_STORABLE_YEAR ? undefined : end;
}

export function createdAtRange(
  { from, to }: DayRange,
  timeZone: string,
): { gte: Date | undefined; lt: Date | undefined } {
  return {
    gte: from === undefined ? undefined : startOfDayInTimeZone(from, timeZone),
    lt: to === undefined ? undefined : endOfRange(to, timeZone),
  };
}
