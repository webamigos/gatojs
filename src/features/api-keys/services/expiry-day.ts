export const MAX_EXPIRY_YEARS = 5;

function todayIn(timeZone: string, now: Date): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return [value("year"), value("month"), value("day")];
}

function isoDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isAllowedExpiryDay(
  day: string,
  timeZone: string,
  now: Date,
): boolean {
  const [year, month, date] = todayIn(timeZone, now);
  const lastYear = year + MAX_EXPIRY_YEARS;
  const first = isoDay(year, month, date);
  const last = isoDay(
    lastYear,
    month,
    Math.min(date, lastDayOfMonth(lastYear, month)),
  );
  return day >= first && day <= last;
}
