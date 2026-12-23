import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRetryAfter, retryDelayMs } from "@/shared/lib/outbound/retry";

const NOW = new Date("2026-12-19T10:00:05.000Z");

describe("parseRetryAfter", () => {
  it.each([
    ["120", 120],
    ["0", 0],
    ["604800", 604_800],
    ["Sat, 19 Dec 2026 10:02:05 GMT", 120],
  ])("reads %j as %i seconds", (value, seconds) => {
    expect(parseRetryAfter(value, NOW)).toBe(seconds);
  });

  it.each([
    undefined,
    "",
    " ",
    "1.5",
    "soon",
    "-5",
    "1e3",
    "0x10",
    "Infinity",
    "xSat, 19 Dec 2026 10:02:05 GMT",
    "Sat, 19 Dec 2026 10:02:05 GMT, 7",
  ])("does not read %j", (value) => {
    expect(parseRetryAfter(value, NOW)).toBeUndefined();
  });

  it.each(["Sat, 19 Dec 2026 10:00:05 GMT", "Sat, 19 Dec 2026 09:00:00 GMT"])(
    "adds no delay for %s, which is not in the future",
    (value) => {
      expect(
        retryDelayMs({
          attempt: 1,
          random: () => 0.5,
          retryAfterSeconds: parseRetryAfter(value, NOW),
        }),
      ).toBe(5000);
    },
  );

  it("reads a date in the past as 0 seconds", () => {
    expect(parseRetryAfter("Sat, 19 Dec 2026 09:00:00 GMT", NOW)).toBe(0);
  });

  it("rounds the time between two seconds up", () => {
    expect(
      parseRetryAfter(
        "Sat, 19 Dec 2026 10:02:05 GMT",
        new Date("2026-12-19T10:00:05.400Z"),
      ),
    ).toBe(120);
  });

  describe("in the date formats of RFC 9110", () => {
    const NOON = new Date("2026-12-22T12:00:00.000Z");

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    describe.each(["UTC", "America/New_York", "Asia/Tokyo"])(
      "on a server in %s",
      (timezone) => {
        it.each([
          ["IMF-fixdate", "Tue, 22 Dec 2026 12:01:00 GMT"],
          ["RFC 850", "Tuesday, 22-Dec-26 12:01:00 GMT"],
          ["asctime", "Tue Dec 22 12:01:00 2026"],
        ])("reads a minute from now as 60 seconds: %s", (_format, value) => {
          vi.stubEnv("TZ", timezone);

          expect(parseRetryAfter(value, NOON)).toBe(60);
        });
      },
    );

    it("reads an asctime day of one digit, which is padded with a space", () => {
      expect(
        parseRetryAfter(
          "Sun Dec  6 12:01:00 2026",
          new Date("2026-12-06T12:00:00.000Z"),
        ),
      ).toBe(60);
    });

    it.each(["Tuesday, 22-Dec-26 11:00:00 GMT", "Tue Dec 22 11:00:00 2026"])(
      "adds no delay for %s, which has passed",
      (value) => {
        expect(
          retryDelayMs({
            attempt: 1,
            random: () => 0.5,
            retryAfterSeconds: parseRetryAfter(value, NOON),
          }),
        ).toBe(5000);
      },
    );

    it.each([
      "1.5",
      "tomorrow",
      "",
      "xTuesday, 22-Dec-26 12:01:00 GMT",
      "Tuesday, 22-Dec-26 12:01:00 GMT, 7",
      "Tuesday, 22-Dec-26 12:01:00",
      "xTue Dec 22 12:01:00 2026",
      "Tue Dec 22 12:01:00 2026, 7",
      "2026-12-22T12:01:00Z",
      "Dec 22 2026",
    ])("does not read %j", (value) => {
      expect(parseRetryAfter(value, NOON)).toBeUndefined();
    });
  });

  describe("for a date that does not exist", () => {
    const NEW_YEAR = new Date("2026-01-01T00:00:00.000Z");

    it.each([
      ["31 February, IMF-fixdate", "Sat, 31 Feb 2026 10:00:00 GMT"],
      ["31 February, RFC 850", "Saturday, 31-Feb-26 10:00:00 GMT"],
      ["31 February, asctime", "Sat Feb 31 10:00:00 2026"],
      ["31 April, IMF-fixdate", "Fri, 31 Apr 2026 10:00:00 GMT"],
      ["31 April, RFC 850", "Friday, 31-Apr-26 10:00:00 GMT"],
      ["31 April, asctime", "Fri Apr 31 10:00:00 2026"],
      ["29 February 2027, IMF-fixdate", "Mon, 29 Feb 2027 10:00:00 GMT"],
      ["29 February 2027, RFC 850", "Monday, 29-Feb-27 10:00:00 GMT"],
      ["29 February 2027, asctime", "Mon Feb 29 10:00:00 2027"],
      ["29 February 2100, IMF-fixdate", "Mon, 29 Feb 2100 10:00:00 GMT"],
      ["29 February 2100, asctime", "Mon Feb 29 10:00:00 2100"],
      ["day 00, IMF-fixdate", "Sat, 00 Mar 2026 10:00:00 GMT"],
      ["day 00, RFC 850", "Saturday, 00-Mar-26 10:00:00 GMT"],
      ["day 00, asctime", "Sat Mar 00 10:00:00 2026"],
      ["day 0 padded with a space, asctime", "Sat Mar  0 10:00:00 2026"],
      ["day 32, IMF-fixdate", "Sun, 32 Jan 2026 10:00:00 GMT"],
      ["day 32, RFC 850", "Sunday, 32-Jan-26 10:00:00 GMT"],
      ["day 32, asctime", "Sun Jan 32 10:00:00 2026"],
    ])("reads nothing: %s", (_case, value) => {
      expect(parseRetryAfter(value, NEW_YEAR)).toBeUndefined();
    });

    it.each([
      ["IMF-fixdate", "Tue, 10 Mar 2026 24:00:00 GMT"],
      ["RFC 850", "Tuesday, 10-Mar-26 24:00:00 GMT"],
      ["asctime", "Tue Mar 10 24:00:00 2026"],
    ])("reads nothing for the hour 24: %s", (_format, value) => {
      expect(parseRetryAfter(value, NEW_YEAR)).toBeUndefined();
    });
  });

  describe("for a date at the edge of a month", () => {
    it.each([
      [
        "Tue, 29 Feb 2028 12:01:00 GMT",
        new Date("2028-02-29T12:00:00.000Z"),
        60,
      ],
      [
        "Tuesday, 29-Feb-28 12:01:00 GMT",
        new Date("2028-02-29T12:00:00.000Z"),
        60,
      ],
      ["Tue Feb 29 12:01:00 2028", new Date("2028-02-29T12:00:00.000Z"), 60],
      [
        "Thu, 01 Jan 2026 00:00:00 GMT",
        new Date("2025-12-31T23:59:00.000Z"),
        60,
      ],
      [
        "Thursday, 01-Jan-26 00:00:00 GMT",
        new Date("2025-12-31T23:59:00.000Z"),
        60,
      ],
      ["Thu Jan  1 00:00:00 2026", new Date("2025-12-31T23:59:00.000Z"), 60],
      [
        "Sat, 31 Jan 2026 23:59:59 GMT",
        new Date("2026-01-31T23:58:59.000Z"),
        60,
      ],
      [
        "Saturday, 31-Jan-26 23:59:59 GMT",
        new Date("2026-01-31T23:58:59.000Z"),
        60,
      ],
      ["Sat Jan 31 23:59:59 2026", new Date("2026-01-31T23:58:59.000Z"), 60],
      [
        "Thu, 30 Apr 2026 23:59:59 GMT",
        new Date("2026-04-30T23:58:59.000Z"),
        60,
      ],
      [
        "Thursday, 30-Apr-26 23:59:59 GMT",
        new Date("2026-04-30T23:58:59.000Z"),
        60,
      ],
      ["Thu Apr 30 23:59:59 2026", new Date("2026-04-30T23:58:59.000Z"), 60],
    ])("reads %j", (value, now, seconds) => {
      expect(parseRetryAfter(value, now)).toBe(seconds);
    });
  });

  describe("on a server whose local day differs from the UTC day", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it.each([
      ["America/New_York", 21],
      ["Asia/Tokyo", 22],
    ])("runs these tests in the timezone %s", (timezone, localDay) => {
      vi.stubEnv("TZ", timezone);

      expect(new Date("2026-12-22T00:30:00.000Z").getDate()).toBe(localDay);
    });

    describe.each(["America/New_York", "Asia/Tokyo"])("in %s", (timezone) => {
      it.each([
        ["Tue, 22 Dec 2026 00:30:00 GMT", 1800],
        ["Tuesday, 22-Dec-26 00:30:00 GMT", 1800],
        ["Tue Dec 22 00:30:00 2026", 1800],
        ["Tue, 22 Dec 2026 23:30:00 GMT", 84_600],
        ["Tuesday, 22-Dec-26 23:30:00 GMT", 84_600],
        ["Tue Dec 22 23:30:00 2026", 84_600],
      ])("reads %j as %i seconds", (value, seconds) => {
        vi.stubEnv("TZ", timezone);

        expect(
          parseRetryAfter(value, new Date("2026-12-22T00:00:00.000Z")),
        ).toBe(seconds);
      });
    });
  });

  test.prop([fc.string()])(
    "returns whole seconds or nothing for any header",
    (value) => {
      const seconds = parseRetryAfter(value, NOW);

      expect(seconds === undefined || Number.isInteger(seconds)).toBe(true);
    },
  );
});
