import { DEFAULT_TIMEZONE } from "@/shared/lib/timezone";

export interface TimezoneOption {
  value: string;
  offset: string;
  label: string;
}

const LONG_OFFSET = /^GMT([+-])(\d{2}):(\d{2})/;
const ZERO_OFFSET = "UTC+00:00";
// WHY: some zones change their offset in the middle of a UTC hour.
const HALF_HOUR_MS = 1_800_000;

let cached: { halfHour: number; options: readonly TimezoneOption[] } | null =
  null;

export function utcOffsetLabel(timeZone: string, now: Date): string {
  const zoneName = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = zoneName ? LONG_OFFSET.exec(zoneName) : null;
  if (!match) {
    return ZERO_OFFSET;
  }
  const [, sign, hours, minutes] = match;
  return `UTC${sign}${hours}:${minutes}`;
}

function toOption(zone: string, now: Date): TimezoneOption {
  const offset = utcOffsetLabel(zone, now);
  return { value: zone, offset, label: `(${offset}) ${zone}` };
}

export function timezoneOptions(
  now: Date,
  zones: readonly string[] = Intl.supportedValuesOf("timeZone"),
): TimezoneOption[] {
  return [
    DEFAULT_TIMEZONE,
    ...zones.filter((zone) => zone !== DEFAULT_TIMEZONE),
  ].map((zone) => toOption(zone, now));
}

export function cachedTimezoneOptions(now: Date): readonly TimezoneOption[] {
  const halfHour = Math.floor(now.getTime() / HALF_HOUR_MS);
  if (cached?.halfHour !== halfHour) {
    cached = {
      halfHour,
      options: Object.freeze(
        timezoneOptions(now).map((option) => Object.freeze(option)),
      ),
    };
  }
  return cached.options;
}
