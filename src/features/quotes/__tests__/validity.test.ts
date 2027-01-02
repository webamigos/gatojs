import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertValidUntil } from "../services/validity";

const INVALID = { name: "DomainError", code: "core.invalid-input" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-01T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the last valid day", () => {
  it.each(["2027-03-01", "2027-03-31", "2032-02-29", "2032-03-01"])(
    "can be %s, at most five years ahead",
    (day) => {
      expect(() =>
        assertValidUntil({ timezone: "Europe/Warsaw" }, day),
      ).not.toThrow();
    },
  );

  it.each(["2032-03-02", "2033-01-01", "9999-12-31"])(
    "cannot be %s, more than five years ahead",
    (day) => {
      expect(() =>
        assertValidUntil({ timezone: "Europe/Warsaw" }, day),
      ).toThrow(expect.objectContaining(INVALID));
    },
  );

  it("counts the years from today in the timezone of the organization", () => {
    vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));

    expect(() =>
      assertValidUntil({ timezone: "Europe/Warsaw" }, "2032-03-02"),
    ).not.toThrow();
    expect(() => assertValidUntil({ timezone: "UTC" }, "2032-03-02")).toThrow(
      expect.objectContaining(INVALID),
    );
  });

  it("may have passed, because only sending checks it", () => {
    expect(() =>
      assertValidUntil({ timezone: "Europe/Warsaw" }, "2027-02-28"),
    ).not.toThrow();
  });
});
