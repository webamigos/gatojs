import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { answerRefusal } from "../services/save-answer";

const FIRST_OF_MARCH = new Date("2027-03-01T00:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T10:00:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("why a version takes no answer", () => {
  it.each([
    ["sent", null],
    ["expired", "quotes.expired"],
    ["accepted", "quotes.already-accepted"],
    ["rejected", "quotes.already-rejected"],
    ["superseded", "quotes.outdated"],
    ["draft", "quotes.not-sent"],
    ["pending_approval", "quotes.not-sent"],
    ["approved", "quotes.not-sent"],
  ])("on the last valid day, when it is %s: %s", (status, code) => {
    expect(
      answerRefusal({ status, validUntil: FIRST_OF_MARCH }, "Europe/Warsaw"),
    ).toBe(code);
  });

  it.each([
    ["sent", "quotes.expired"],
    ["expired", "quotes.expired"],
    ["accepted", "quotes.already-accepted"],
    ["rejected", "quotes.already-rejected"],
    ["superseded", "quotes.outdated"],
    ["draft", "quotes.not-sent"],
    ["pending_approval", "quotes.not-sent"],
    ["approved", "quotes.not-sent"],
  ])("after the last valid day, when it is %s: %s", (status, code) => {
    vi.setSystemTime(new Date("2027-04-01T10:00:00.000Z"));

    expect(
      answerRefusal({ status, validUntil: FIRST_OF_MARCH }, "Europe/Warsaw"),
    ).toBe(code);
  });

  it.each([
    ["Europe/Warsaw", "2027-03-01T22:59:59.999Z", null],
    ["Europe/Warsaw", "2027-03-01T23:00:00.000Z", "quotes.expired"],
    ["UTC", "2027-03-01T23:59:59.999Z", null],
    ["UTC", "2027-03-02T00:00:00.000Z", "quotes.expired"],
    ["America/New_York", "2027-03-02T04:59:59.999Z", null],
    ["America/New_York", "2027-03-02T05:00:00.000Z", "quotes.expired"],
  ])("in %s at %s: %s", (timezone, now, code) => {
    vi.setSystemTime(new Date(now));

    expect(
      answerRefusal({ status: "sent", validUntil: FIRST_OF_MARCH }, timezone),
    ).toBe(code);
  });

  test.prop([
    fc.constantFrom("sent", "expired"),
    fc.integer({ min: 2, max: 3650 }),
    fc.constantFrom("UTC", "Europe/Warsaw", "Pacific/Auckland"),
  ])(
    "is always the end of the quote two days later or more",
    (status, days, timezone) => {
      vi.setSystemTime(FIRST_OF_MARCH.getTime() + days * 86_400_000);

      expect(
        answerRefusal({ status, validUntil: FIRST_OF_MARCH }, timezone),
      ).toBe("quotes.expired");
    },
  );
});
