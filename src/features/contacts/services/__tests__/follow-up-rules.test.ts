import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertDueOn, followUpState } from "../follow-up-rules";

const INVALID = expect.objectContaining({ code: "core.invalid-input" });

const day = fc
  .date({
    min: new Date("2000-01-01T00:00:00.000Z"),
    max: new Date("2100-12-31T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

describe("the state of a follow-up", () => {
  it.each([
    ["2027-03-01", "overdue"],
    ["2026-12-31", "overdue"],
    ["2027-03-02", "today"],
    ["2027-03-03", "later"],
    ["2028-01-01", "later"],
  ])("for %s on 2027-03-02 is %s", (dueOn, state) => {
    expect(followUpState(dueOn, "2027-03-02")).toBe(state);
  });

  test.prop([day])("is today on its own day", (dueOn) => {
    expect(followUpState(dueOn, dueOn)).toBe("today");
  });

  test.prop([day, day])(
    "of two different days is overdue for one and later for the other",
    (one, other) => {
      fc.pre(one !== other);

      expect(
        [followUpState(one, other), followUpState(other, one)].toSorted(),
      ).toEqual(["later", "overdue"]);
    },
  );
});

describe("the day that is checked on the server", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2027-03-01T23:30:00.000Z"),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["Europe/Warsaw", "2027-03-02"],
    ["Europe/Warsaw", "2032-03-02"],
    ["UTC", "2027-03-01"],
    ["UTC", "2032-03-01"],
    ["America/New_York", "2027-03-01"],
  ])("in %s may be %s", (timezone, dueOn) => {
    expect(() => assertDueOn({ timezone }, dueOn)).not.toThrow();
  });

  it.each([
    ["Europe/Warsaw", "2027-03-01"],
    ["Europe/Warsaw", "2032-03-03"],
    ["UTC", "2027-02-28"],
    ["UTC", "2032-03-02"],
  ])("in %s may not be %s", (timezone, dueOn) => {
    expect(() => assertDueOn({ timezone }, dueOn)).toThrow(INVALID);
  });
});
