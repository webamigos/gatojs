import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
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

  it("rounds the time between two seconds up", () => {
    expect(
      parseRetryAfter(
        "Sat, 19 Dec 2026 10:02:05 GMT",
        new Date("2026-12-19T10:00:05.400Z"),
      ),
    ).toBe(120);
  });

  test.prop([fc.string()])(
    "returns whole seconds or nothing for any header",
    (value) => {
      const seconds = parseRetryAfter(value, NOW);

      expect(seconds === undefined || Number.isInteger(seconds)).toBe(true);
    },
  );
});
