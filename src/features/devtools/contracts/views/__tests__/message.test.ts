import { describe, expect, it } from "vitest";
import {
  durationLabel,
  isDataRecord,
  recordOf,
  recordsIn,
  textOf,
  textOrNull,
} from "../message";

describe("durationLabel", () => {
  it("rounds numbers and shows a dash for null", () => {
    expect(durationLabel(12.4)).toBe("12 ms");
    expect(durationLabel(0)).toBe("0 ms");
    expect(durationLabel(null)).toBe("-");
  });

  it.each(["5", undefined, {}, true])(
    "shows a dash for the non-numeric value %j",
    (value) => {
      expect(durationLabel(value as never)).toBe("-");
    },
  );
});

describe("text and record helpers", () => {
  it.each([42, null, undefined, true, {}, ["a"]])(
    "textOf gives an empty string for %j",
    (value) => {
      expect(textOf(value)).toBe("");
    },
  );

  it("textOf keeps strings", () => {
    expect(textOf("users.invite")).toBe("users.invite");
    expect(textOf("")).toBe("");
  });

  it.each([42, null, undefined, true, {}])(
    "textOrNull gives null for %j",
    (value) => {
      expect(textOrNull(value)).toBeNull();
    },
  );

  it("textOrNull keeps strings", () => {
    expect(textOrNull("x")).toBe("x");
    expect(textOrNull("")).toBe("");
  });

  it("recognizes plain objects only", () => {
    expect(isDataRecord({ a: 1 })).toBe(true);
    expect(isDataRecord({})).toBe(true);
    expect(isDataRecord([])).toBe(false);
    expect(isDataRecord(null)).toBe(false);
    expect(isDataRecord("x")).toBe(false);
    expect(isDataRecord(3)).toBe(false);
  });

  it("recordOf falls back to an empty object", () => {
    expect(recordOf({ a: 1 })).toEqual({ a: 1 });
    expect(recordOf([1])).toEqual({});
    expect(recordOf(null)).toEqual({});
    expect(recordOf("x")).toEqual({});
  });

  it("recordsIn keeps only objects of an array", () => {
    expect(recordsIn([1, { a: 1 }, null, [2], "x", { b: 2 }])).toEqual([
      { a: 1 },
      { b: 2 },
    ]);
    expect(recordsIn("nope")).toEqual([]);
    expect(recordsIn(undefined)).toEqual([]);
    expect(recordsIn({ 0: { a: 1 } })).toEqual([]);
  });
});
