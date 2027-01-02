import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { isAllowedDueOn } from "../follow-up-day";

const day = fc
  .date({
    min: new Date("2000-01-01T00:00:00.000Z"),
    max: new Date("2100-12-31T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

describe("the day of a follow-up", () => {
  it.each([
    ["2027-03-02", "2027-03-01", false],
    ["2027-03-02", "2027-03-02", true],
    ["2027-03-02", "2027-03-03", true],
    ["2027-03-02", "2032-03-01", true],
    ["2027-03-02", "2032-03-02", true],
    ["2027-03-02", "2032-03-03", false],
    ["2027-03-02", "2026-12-31", false],
    ["2027-12-31", "2032-12-31", true],
    ["2027-12-31", "2033-01-01", false],
    ["2028-02-29", "2028-02-28", false],
    ["2028-02-29", "2028-02-29", true],
    ["2028-02-29", "2033-02-28", true],
    ["2028-02-29", "2033-03-01", true],
    ["2028-02-29", "2033-03-02", false],
    ["2027-02-28", "2032-02-28", true],
    ["2027-02-28", "2032-02-29", false],
  ])("on %s is %s: %s", (today, dueOn, isAllowed) => {
    expect(isAllowedDueOn(dueOn, today)).toBe(isAllowed);
  });

  test.prop([day])("may always be today", (today) => {
    expect(isAllowedDueOn(today, today)).toBe(true);
  });

  test.prop([day, day])(
    "of two different days allows at most one of them on the other",
    (one, other) => {
      fc.pre(one !== other);

      expect(isAllowedDueOn(one, other) && isAllowedDueOn(other, one)).toBe(
        false,
      );
    },
  );
});
