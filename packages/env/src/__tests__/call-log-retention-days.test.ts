import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { CORE_ENV_NAMES, parseEnv } from "../index";

const validCore = {
  DATABASE_URL: "postgresql://localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

function parseDays(value: string | undefined) {
  const source =
    value === undefined
      ? { ...validCore }
      : { ...validCore, CALL_LOG_RETENTION_DAYS: value };
  return parseEnv(source, []).CALL_LOG_RETENTION_DAYS;
}

describe("CALL_LOG_RETENTION_DAYS", () => {
  it.each([undefined, "", "   "])(
    "is 30 when missing or blank (%j)",
    (value) => {
      expect(parseDays(value)).toBe(30);
    },
  );

  it.each([
    ["1", 1],
    ["30", 30],
    ["365", 365],
  ])("accepts %j as the number %i", (value, expected) => {
    expect(parseDays(value)).toBe(expected);
  });

  it.each(["0", "-1", "366", "abc", "1.5", "30d"])(
    "rejects %j and names the variable",
    (value) => {
      expect(() => parseDays(value)).toThrow(/CALL_LOG_RETENTION_DAYS/);
    },
  );

  it("is a core variable name", () => {
    expect(CORE_ENV_NAMES).toContain("CALL_LOG_RETENTION_DAYS");
  });

  test.prop([fc.integer({ min: 1, max: 365 })])(
    "every whole number from 1 to 365 parses to itself",
    (days) => {
      expect(parseDays(String(days))).toBe(days);
    },
  );
});
