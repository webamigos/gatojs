// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { reminderWindow } from "../digest-window";

describe("the window of the reminders", () => {
  it.each([
    [
      "3 days, after a run two days ago",
      3,
      "2027-03-02T07:00:00.000Z",
      "2027-03-04T07:00:00.000Z",
      "Europe/Warsaw",
      "2027-02-27T23:00:00.000Z",
      "2027-03-01T23:00:00.000Z",
    ],
    [
      "1 day, after the run of yesterday",
      1,
      "2027-03-03T07:00:00.000Z",
      "2027-03-04T07:00:00.000Z",
      "Europe/Warsaw",
      "2027-03-02T23:00:00.000Z",
      "2027-03-03T23:00:00.000Z",
    ],
    [
      "3 days in New York",
      3,
      "2027-03-03T13:00:00.000Z",
      "2027-03-04T13:00:00.000Z",
      "America/New_York",
      "2027-03-01T05:00:00.000Z",
      "2027-03-02T05:00:00.000Z",
    ],
    [
      "3 days, when New York changed the clock in between",
      3,
      "2027-03-12T13:00:00.000Z",
      "2027-03-15T12:00:00.000Z",
      "America/New_York",
      "2027-03-10T05:00:00.000Z",
      "2027-03-13T05:00:00.000Z",
    ],
    [
      "3 days, from the day of the clock change in New York to the day after it",
      3,
      "2027-03-16T12:00:00.000Z",
      "2027-03-17T12:00:00.000Z",
      "America/New_York",
      "2027-03-14T05:00:00.000Z",
      "2027-03-15T04:00:00.000Z",
    ],
    [
      "1 day, when Warsaw changed the clock in between",
      1,
      "2027-03-26T07:00:00.000Z",
      "2027-03-29T06:00:00.000Z",
      "Europe/Warsaw",
      "2027-03-25T23:00:00.000Z",
      "2027-03-28T22:00:00.000Z",
    ],
    [
      "2 days, up to the day of the clock change in Warsaw",
      2,
      "2027-03-26T07:00:00.000Z",
      "2027-03-29T06:00:00.000Z",
      "Europe/Warsaw",
      "2027-03-24T23:00:00.000Z",
      "2027-03-27T23:00:00.000Z",
    ],
    [
      "1 day in Tokyo, where it is already the next day",
      1,
      "2027-03-02T14:59:00.000Z",
      "2027-03-03T22:00:00.000Z",
      "Asia/Tokyo",
      "2027-03-01T15:00:00.000Z",
      "2027-03-03T15:00:00.000Z",
    ],
    [
      "365 days",
      365,
      "2026-12-31T07:00:00.000Z",
      "2027-01-01T07:00:00.000Z",
      "Europe/Warsaw",
      "2025-12-31T23:00:00.000Z",
      "2026-01-01T23:00:00.000Z",
    ],
    [
      "2 days after a leap day",
      2,
      "2028-02-29T07:00:00.000Z",
      "2028-03-01T07:00:00.000Z",
      "Europe/Warsaw",
      "2028-02-27T23:00:00.000Z",
      "2028-02-28T23:00:00.000Z",
    ],
  ])(
    "starts and ends at midnight of the organization: %s",
    (_name, days, lastSentAt, now, timezone, from, before) => {
      expect(
        reminderWindow(days, new Date(lastSentAt), new Date(now), timezone),
      ).toStrictEqual({ from: new Date(from), before: new Date(before) });
    },
  );

  it("has no lower end for a person who never got a mail", () => {
    expect(
      reminderWindow(
        3,
        null,
        new Date("2027-03-04T07:00:00.000Z"),
        "Europe/Warsaw",
      ),
    ).toStrictEqual({
      from: null,
      before: new Date("2027-03-01T23:00:00.000Z"),
    });
  });

  it("is empty for the second run of one day", () => {
    expect(
      reminderWindow(
        3,
        new Date("2027-03-04T07:00:00.000Z"),
        new Date("2027-03-04T22:59:59.999Z"),
        "Europe/Warsaw",
      ),
    ).toStrictEqual({
      from: new Date("2027-03-01T23:00:00.000Z"),
      before: new Date("2027-03-01T23:00:00.000Z"),
    });
  });

  const moment = fc.date({
    min: new Date("2026-01-01T00:00:00.000Z"),
    max: new Date("2028-12-31T00:00:00.000Z"),
    noInvalidDate: true,
  });

  test.prop([
    fc.integer({ min: 1, max: 400 }),
    fc.tuple(moment, moment, moment),
    fc.constantFrom(
      "Europe/Warsaw",
      "America/New_York",
      "Asia/Tokyo",
      "Pacific/Chatham",
      "UTC",
    ),
  ])(
    "starts where the window of the previous run ended, so no reminder is lost or sent twice",
    (days, moments, timezone) => {
      const [first, second, third] = moments.toSorted(
        (one, other) => one.getTime() - other.getTime(),
      );

      const previous = reminderWindow(days, first, second, timezone);
      const next = reminderWindow(days, second, third, timezone);

      expect(next.from).toStrictEqual(previous.before);
      expect(next.before.getTime()).toBeGreaterThanOrEqual(
        previous.before.getTime(),
      );
    },
  );
});
