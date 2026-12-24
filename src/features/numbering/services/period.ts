import { isCalendarDay } from "@/shared/lib/timezone";

export interface NumberingPeriod {
  readonly reset: "monthly" | "yearly" | "never";
  readonly yearStartsIn: number;
}

export function yearAndMonthOf(day: string): { year: number; month: number } {
  if (!isCalendarDay(day)) {
    throw new RangeError(`Invalid calendar day: ${day}`);
  }
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) };
}

export function fiscalYearOf(
  { yearStartsIn }: NumberingPeriod,
  day: string,
): number {
  const { year, month } = yearAndMonthOf(day);
  return month < yearStartsIn ? year - 1 : year;
}

export function fourDigitYear(year: number): string {
  return String(year).padStart(4, "0");
}

export function periodOf(numbering: NumberingPeriod, day: string): string {
  const year = fourDigitYear(fiscalYearOf(numbering, day));
  switch (numbering.reset) {
    case "never":
      return "all";
    case "monthly":
      return day.slice(0, "YYYY-MM".length);
    case "yearly":
      return numbering.yearStartsIn === 1 ? year : `FY${year}`;
  }
}
