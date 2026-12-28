// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overdueBefore } from "../overdue-before";

describe("the moment before which a record is overdue", () => {
  it.each([
    [
      "30 days in Warsaw, on the evening of the last day",
      30,
      "2027-03-31T16:20:00.000Z",
      "Europe/Warsaw",
      "2027-02-28T23:00:00.000Z",
    ],
    [
      "30 days in Warsaw, one millisecond before midnight",
      30,
      "2027-03-31T21:59:59.999Z",
      "Europe/Warsaw",
      "2027-02-28T23:00:00.000Z",
    ],
    [
      "30 days in Warsaw, at midnight",
      30,
      "2027-03-31T22:00:00.000Z",
      "Europe/Warsaw",
      "2027-03-01T23:00:00.000Z",
    ],
    [
      "1 day in Warsaw, just after the short day",
      1,
      "2027-03-28T22:20:00.000Z",
      "Europe/Warsaw",
      "2027-03-27T23:00:00.000Z",
    ],
    [
      "1 day in Warsaw, on the day after the short day has passed",
      1,
      "2027-03-30T10:00:00.000Z",
      "Europe/Warsaw",
      "2027-03-28T22:00:00.000Z",
    ],
    [
      "2 days in Warsaw, over the short day",
      2,
      "2027-03-28T22:20:00.000Z",
      "Europe/Warsaw",
      "2027-03-26T23:00:00.000Z",
    ],
    [
      "30 days in New York, one minute before midnight",
      30,
      "2027-04-01T03:59:00.000Z",
      "America/New_York",
      "2027-03-01T05:00:00.000Z",
    ],
    [
      "30 days in New York, after midnight",
      30,
      "2027-04-01T04:20:00.000Z",
      "America/New_York",
      "2027-03-02T05:00:00.000Z",
    ],
    [
      "1 day in New York, just after the short day",
      1,
      "2027-03-15T04:20:00.000Z",
      "America/New_York",
      "2027-03-14T05:00:00.000Z",
    ],
    [
      "1 day in New York, on the short day",
      1,
      "2027-03-14T12:00:00.000Z",
      "America/New_York",
      "2027-03-13T05:00:00.000Z",
    ],
    [
      "1 day in New York, just after the long day of the autumn",
      1,
      "2027-11-08T05:20:00.000Z",
      "America/New_York",
      "2027-11-07T04:00:00.000Z",
    ],
    [
      "30 days at +14, where the day starts 14 hours before UTC",
      30,
      "2027-03-31T10:20:00.000Z",
      "Pacific/Kiritimati",
      "2027-03-01T10:00:00.000Z",
    ],
    [
      "30 days at +14, one minute before midnight",
      30,
      "2027-03-31T09:59:00.000Z",
      "Pacific/Kiritimati",
      "2027-02-28T10:00:00.000Z",
    ],
    [
      "1 day after a leap day",
      1,
      "2028-03-01T07:00:00.000Z",
      "Europe/Warsaw",
      "2028-02-28T23:00:00.000Z",
    ],
    [
      "365 days, over the new year",
      365,
      "2027-01-01T07:00:00.000Z",
      "Europe/Warsaw",
      "2025-12-31T23:00:00.000Z",
    ],
  ])("is %s", (_name, days, now, timezone, expected) => {
    expect(overdueBefore(days, new Date(now), timezone)).toStrictEqual(
      new Date(expected),
    );
  });

  test.prop([
    fc.integer({ min: 1, max: 400 }),
    fc.integer({ min: 1, max: 400 }),
    fc.date({
      min: new Date("2026-01-01T00:00:00.000Z"),
      max: new Date("2028-12-31T00:00:00.000Z"),
      noInvalidDate: true,
    }),
    fc.constantFrom(
      "Europe/Warsaw",
      "America/New_York",
      "Pacific/Kiritimati",
      "Pacific/Chatham",
      "UTC",
    ),
  ])(
    "goes back by whole days, so two steps are the same as one long step",
    (first, second, now, timezone) => {
      const inTwoSteps = overdueBefore(
        second,
        overdueBefore(first, now, timezone),
        timezone,
      );

      expect(inTwoSteps).toStrictEqual(
        overdueBefore(first + second, now, timezone),
      );
    },
  );
});
