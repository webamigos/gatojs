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
  return {
    day: calendarDayInTimeZone(date, timeZone),
    time: new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date),
  };
}

function minutesOf(time: string): number | null {
  const match = TIME_PATTERN.exec(time);
  return match && Number(match[1]) * MINUTES_IN_HOUR + Number(match[2]);
}

export function momentOf(
  { day, time }: LocalMoment,
  timeZone: string,
): Date | null {
  const minutes = minutesOf(time);
  if (minutes === null) {
    return null;
  }
  const start = startOfDayInTimeZone(day, timeZone).getTime();
  const guess = new Date(start + minutes * MINUTE_MS);
  // WHY: on the day of a clock change the hours after it are moved by the change.
  const moved = minutes - (minutesOf(localMoment(guess, timeZone).time) ?? 0);
  return new Date(guess.getTime() + moved * MINUTE_MS);
}
