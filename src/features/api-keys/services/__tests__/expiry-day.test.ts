import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

import {
  isAllowedExpiryDay,
  MAX_EXPIRY_YEARS,
} from "@/features/api-keys/services/expiry-day";

const NOW = new Date("2026-03-01T12:00:00.000Z");

function isoDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

describe("MAX_EXPIRY_YEARS", () => {
  it("is 5", () => {
    expect(MAX_EXPIRY_YEARS).toBe(5);
  });
});

describe("isAllowedExpiryDay in Europe/Warsaw on 2026-03-01", () => {
  it.each([
    ["2026-03-01", true],
    ["2026-02-28", false],
    ["2031-03-01", true],
    ["2031-03-02", false],
    ["2030-03-01", true],
    ["2032-03-01", false],
    ["2026-03-02", true],
    ["9999-12-31", false],
    ["2000-01-01", false],
  ])("%s is %s", (day, expected) => {
    expect(isAllowedExpiryDay(day, "Europe/Warsaw", NOW)).toBe(expected);
  });

  test.prop([
    fc.integer({ min: 2032, max: 9999 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  ])("refuses every day from 2032 on", (year, month, day) => {
    expect(
      isAllowedExpiryDay(isoDay(year, month, day), "Europe/Warsaw", NOW),
    ).toBe(false);
  });

  test.prop([
    fc.integer({ min: 1, max: 2025 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  ])("refuses every day before 2026", (year, month, day) => {
    expect(
      isAllowedExpiryDay(isoDay(year, month, day), "Europe/Warsaw", NOW),
    ).toBe(false);
  });

  test.prop([
    fc.integer({ min: 2027, max: 2030 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  ])("accepts every day from 2027 through 2030", (year, month, day) => {
    expect(
      isAllowedExpiryDay(isoDay(year, month, day), "Europe/Warsaw", NOW),
    ).toBe(true);
  });
});

describe("isAllowedExpiryDay follows the organization's day, not the server's", () => {
  const LATE_UTC = new Date("2026-03-01T23:30:00.000Z");
  const EARLY_UTC = new Date("2026-03-01T03:00:00.000Z");

  it.each([
    ["UTC", "2026-03-01", true],
    ["UTC", "2031-03-01", true],
    ["UTC", "2031-03-02", false],
    ["Asia/Tokyo", "2026-03-01", false],
    ["Asia/Tokyo", "2026-03-02", true],
    ["Asia/Tokyo", "2031-03-02", true],
    ["Asia/Tokyo", "2031-03-03", false],
  ])("at 2026-03-01T23:30Z in %s %s is %s", (timeZone, day, expected) => {
    expect(isAllowedExpiryDay(day, timeZone, LATE_UTC)).toBe(expected);
  });

  it.each([
    ["America/New_York", "2026-02-28", true],
    ["America/New_York", "2031-02-28", true],
    ["America/New_York", "2031-03-01", false],
    ["UTC", "2026-02-28", false],
    ["UTC", "2026-03-01", true],
    ["UTC", "2031-03-01", true],
  ])("at 2026-03-01T03:00Z in %s %s is %s", (timeZone, day, expected) => {
    expect(isAllowedExpiryDay(day, timeZone, EARLY_UTC)).toBe(expected);
  });
});

describe("isAllowedExpiryDay on a leap day", () => {
  const LEAP = new Date("2028-02-29T12:00:00.000Z");

  it.each([
    ["2028-02-28", false],
    ["2028-02-29", true],
    ["2033-02-28", true],
    ["2033-03-01", false],
  ])("on 2028-02-29 in UTC %s is %s", (day, expected) => {
    expect(isAllowedExpiryDay(day, "UTC", LEAP)).toBe(expected);
  });
});

describe("isAllowedExpiryDay at the year boundary", () => {
  const LAST_DAY = new Date("2026-12-31T12:00:00.000Z");

  it.each([
    ["2026-12-30", false],
    ["2026-12-31", true],
    ["2031-12-31", true],
    ["2032-01-01", false],
  ])("on 2026-12-31 in UTC %s is %s", (day, expected) => {
    expect(isAllowedExpiryDay(day, "UTC", LAST_DAY)).toBe(expected);
  });
});

describe("isAllowedExpiryDay in a year below 1000", () => {
  const EARLY_YEAR = new Date("0999-06-15T12:00:00.000Z");

  it.each([
    ["0999-06-14", false],
    ["0999-06-15", true],
    ["1004-06-15", true],
    ["1004-06-16", false],
  ])("on 0999-06-15 in UTC %s is %s", (day, expected) => {
    expect(isAllowedExpiryDay(day, "UTC", EARLY_YEAR)).toBe(expected);
  });
});
