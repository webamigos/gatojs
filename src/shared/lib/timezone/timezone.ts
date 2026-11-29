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
