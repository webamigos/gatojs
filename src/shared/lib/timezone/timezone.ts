export const DEFAULT_TIMEZONE = "UTC";

export type DateTimeStyle = "date" | "dateTime" | "dateTimeWithSeconds";

export interface FormatDateTimeOptions {
  timeZone: string;
  locale: string;
  style?: DateTimeStyle;
}

const IANA_TIME_ZONES: ReadonlySet<string> = new Set(
  Intl.supportedValuesOf("timeZone"),
);

const TIME_STYLES: Record<
  DateTimeStyle,
  Intl.DateTimeFormatOptions["timeStyle"]
> = {
  date: undefined,
  dateTime: "short",
  dateTimeWithSeconds: "medium",
};

export function isIanaTimeZone(value: string): boolean {
  return value === DEFAULT_TIMEZONE || IANA_TIME_ZONES.has(value);
}

export function resolveTimezone(
  organizationZone: string | null | undefined,
  appZone: string | undefined,
): string {
  return organizationZone ?? appZone ?? DEFAULT_TIMEZONE;
}

export function formatDateTime(
  date: Date,
  { timeZone, locale, style = "dateTime" }: FormatDateTimeOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: "short",
    timeStyle: TIME_STYLES[style],
  }).format(date);
}

const CALENDAR_DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseCalendarDay(day: string): [number, number, number] | null {
  const match = CALENDAR_DAY_PATTERN.exec(day);
  if (!match) {
    return null;
  }
  const [year, month, date] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const probe = new Date(Date.UTC(year, month - 1, date));
  const isReal =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === date;
  return isReal ? [year, month, date] : null;
}

export function isCalendarDay(day: string): boolean {
  return parseCalendarDay(day) !== null;
}

function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  const asUtc = new Date(0);
  asUtc.setUTCFullYear(value("year"), value("month") - 1, value("day"));
  asUtc.setUTCHours(value("hour"), value("minute"), value("second"));
  return asUtc.getTime() - Math.floor(instant / 1000) * 1000;
}

export function calendarDayInTimeZone(date: Date, timeZone: string): string {
  const instant = date.getTime();
  return new Date(instant + zoneOffsetMs(instant, timeZone))
    .toISOString()
    .slice(0, "YYYY-MM-DD".length);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function firstInstantFrom(localMidnight: number, timeZone: string): Date {
  const [withEarlierOffset, withLaterOffset] = [
    localMidnight - zoneOffsetMs(localMidnight - DAY_MS, timeZone),
    localMidnight - zoneOffsetMs(localMidnight + DAY_MS, timeZone),
  ];
  // WHY: a clock change can skip midnight or repeat it, so the two offsets give
  // different instants; the first one not still on the previous day is the start.
  const reachesMidnight = (instant: number): boolean =>
    instant + zoneOffsetMs(instant, timeZone) >= localMidnight;
  const earlier = Math.min(withEarlierOffset, withLaterOffset);
  const later = Math.max(withEarlierOffset, withLaterOffset);
  return new Date(reachesMidnight(earlier) ? earlier : later);
}

function utcMidnight(day: string): number {
  const parsed = parseCalendarDay(day);
  if (!parsed) {
    throw new RangeError(`Invalid calendar day: ${day}`);
  }
  const [year, month, date] = parsed;
  return Date.UTC(year, month - 1, date);
}

export function startOfDayInTimeZone(day: string, timeZone: string): Date {
  return firstInstantFrom(utcMidnight(day), timeZone);
}

export function endOfDayInTimeZone(day: string, timeZone: string): Date {
  return firstInstantFrom(utcMidnight(day) + DAY_MS, timeZone);
}
