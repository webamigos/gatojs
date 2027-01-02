import {
  calendarDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";

const MINUTE_MS = 60_000;
const MINUTES_IN_HOUR = 60;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface LocalMoment {
  day: string;
  time: string;
}

export function localMoment(date: Date, timeZone: string): LocalMoment {
  throw new Error("not implemented");
}



export function momentOf(
  { day, time }: LocalMoment,
  timeZone: string,
): Date | null {
  throw new Error("not implemented");
}
