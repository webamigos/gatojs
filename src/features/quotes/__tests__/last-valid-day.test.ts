import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { isAfterLastDay } from "../services/send-version";

const FIRST_OF_MARCH = new Date("2027-03-01T00:00:00.000Z");
const ZONES = [
  "UTC",
  "Europe/Warsaw",
  "America/New_York",
  "Asia/Kolkata",
  "Pacific/Auckland",
  "Pacific/Pago_Pago",
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the last valid day of a quote", () => {
  it.each([
    ["Europe/Warsaw", "2027-03-01T22:59:59.999Z", false],
    ["Europe/Warsaw", "2027-03-01T23:00:00.000Z", true],
    ["UTC", "2027-03-01T23:59:59.999Z", false],
    ["UTC", "2027-03-02T00:00:00.000Z", true],
    ["America/New_York", "2027-03-02T04:59:59.999Z", false],
    ["America/New_York", "2027-03-02T05:00:00.000Z", true],
    ["Pacific/Auckland", "2027-03-01T10:59:59.999Z", false],
    ["Pacific/Auckland", "2027-03-01T11:00:00.000Z", true],
    ["Europe/Warsaw", "2020-01-01T00:00:00.000Z", false],
    ["Europe/Warsaw", "2028-01-01T00:00:00.000Z", true],
  ])("in %s has passed at %s: %s", (timezone, now, hasPassed) => {
    vi.setSystemTime(new Date(now));

    expect(isAfterLastDay(FIRST_OF_MARCH, timezone)).toBe(hasPassed);
  });

  test.prop([
    fc.date({
      min: new Date("2026-01-01T00:00:00.000Z"),
      max: new Date("2036-01-01T00:00:00.000Z"),
      noInvalidDate: true,
    }),
    fc.constantFrom(...ZONES),
  ])(
    "has passed two days later and not two days earlier, in every timezone",
    (moment, timezone) => {
      const lastDay = new Date(`${moment.toISOString().slice(0, 10)}T00:00Z`);

      vi.setSystemTime(lastDay.getTime() - 48 * 3_600_000);
      expect(isAfterLastDay(lastDay, timezone)).toBe(false);
      vi.setSystemTime(lastDay.getTime() + 48 * 3_600_000);
      expect(isAfterLastDay(lastDay, timezone)).toBe(true);
    },
  );
});
