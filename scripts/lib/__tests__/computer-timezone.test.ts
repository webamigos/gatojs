import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computerTimezone } from "../computer-timezone";

describe("computerTimezone", () => {
  it.each(["Europe/Warsaw", "America/New_York", "Asia/Tokyo"])(
    "gives %s when the project sets no timezone",
    (detected) => {
      expect(computerTimezone({ detected, appTimezone: undefined })).toBe(
        detected,
      );
    },
  );

  it.each([
    "UTC",
    "",
    undefined,
    "Mars/Base",
    "Etc/Unknown",
    "+00:00",
    "europe/warsaw",
    " Europe/Warsaw",
    "organization",
  ])("gives null for the detected value %j", (detected) => {
    expect(computerTimezone({ detected, appTimezone: undefined })).toBeNull();
  });

  it.each(["America/New_York", "UTC", "Europe/Warsaw"])(
    "gives null when the project sets %s",
    (appTimezone) => {
      expect(
        computerTimezone({ detected: "Europe/Warsaw", appTimezone }),
      ).toBeNull();
    },
  );

  test.prop([fc.string()])(
    "never gives a value for a text that is not a timezone",
    (text) => {
      expect(
        computerTimezone({ detected: `${text}!`, appTimezone: undefined }),
      ).toBeNull();
    },
  );
});
