import { dayNumber, startOfDayNumber } from "./local-days";

// WHY: since is set before the commit, so a change of the last minute may not be visible yet; the
// next run takes it.
const UNSETTLED_MS = 60_000;

export interface EnteredWindow {
  lastSentAt: Date | null;
  until: Date;
  now: Date;
  timezone: string;
}

export interface ReminderWindow {
  from: Date | null;
  before: Date;
}

export function enteredWindow(
  lastSentAt: Date | null,
  now: Date,
  timezone: string,
): EnteredWindow {
  const until = new Date(now.getTime() - UNSETTLED_MS);
  return { lastSentAt, until, now, timezone };
}

export function runOfMailSentAt(lastSentAt: Date | null): Date | null {
  return lastSentAt && new Date(lastSentAt.getTime() + UNSETTLED_MS);
}

export function waitingDays(since: Date, now: Date, timezone: string): number {
  return dayNumber(now, timezone) - dayNumber(since, timezone);
}

export function reminderWindow(
  days: number,
  lastSentAt: Date | null,
  now: Date,
  timezone: string,
): ReminderWindow {
  const dueBefore = (run: Date) =>
    startOfDayNumber(dayNumber(run, timezone) - days + 1, timezone);
  return { from: lastSentAt && dueBefore(lastSentAt), before: dueBefore(now) };
}
