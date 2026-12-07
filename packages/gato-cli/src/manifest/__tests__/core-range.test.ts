import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isValidCoreRange, satisfiesCoreRange } from "../core-range.js";

describe("satisfiesCoreRange", () => {
  it.each([
    ["~1.2.3", "1.2.3", true],
    ["~1.2.3", "1.2.9", true],
    ["~1.2.3", "1.2.2", false],
    ["~1.2.3", "1.3.0", false],
    ["^1.2.3", "1.2.3", true],
    ["^1.2.3", "1.9.0", true],
    ["^1.2.3", "1.2.2", false],
    ["^1.2.3", "2.0.0", false],
    ["^0.2.0", "0.2.5", true],
    ["^0.2.0", "0.3.0", false],
    ["^0.2.0", "0.1.9", false],
    ["^0.0.3", "0.0.3", true],
    ["^0.0.3", "0.0.4", false],
    ["^0.0.3", "0.0.2", false],
    ["=1.2.3", "1.2.3", true],
    ["=1.2.3", "1.2.4", false],
    ["=1.2.3", "1.2.2", false],
    ["1.2.3", "1.2.3", true],
    ["1.2.3", "1.2.4", false],
    ["1.2.3", "1.2.2", false],
    [">1.2.3", "1.2.3", false],
    [">1.2.3", "1.2.4", true],
    [">1.2.3", "1.2.2", false],
    [">=1.2.3", "1.2.3", true],
    [">=1.2.3", "1.2.2", false],
    ["<=1.2.3", "1.2.3", true],
    ["<=1.2.3", "1.2.4", false],
    ["<=1.2.3", "1.2.2", true],
    ["<1.2.3", "1.2.3", false],
    ["<1.2.3", "1.2.2", true],
    ["<1.2.3", "1.2.4", false],
    [">=1.0.0 <2.0.0", "1.5.0", true],
    [">=1.0.0 <2.0.0", "1.0.0", true],
    [">=1.0.0 <2.0.0", "2.0.0", false],
    [">=1.0.0 <2.0.0", "0.9.9", false],
    [">=1.0.0 <2.0.0", "3.0.0", false],
    ["  >=1.0.0   <2.0.0 ", "1.5.0", true],
    ["  >=1.0.0   <2.0.0 ", "2.0.0", false],
    ["  >=1.0.0   <2.0.0 ", "0.5.0", false],
    [">=0.61.0", "0.60.8", false],
    [">=0.61.0", "0.61.0", true],
    [">=0.61.0", "0.62.3", true],
  ])("range %j with version %s is %s", (range, version, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each(["not a range", "", ">=", "1.2", "^1.2.x", ">=1.0.0 junk"])(
    "throws on the invalid range %j",
    (range) => {
      expect(() => satisfiesCoreRange("1.0.0", range)).toThrow();
    },
  );
});

describe("satisfiesCoreRange: invalid range message", () => {
  it("throws exactly Invalid core range: garbage", () => {
    expect(() => satisfiesCoreRange("1.0.0", "garbage")).toThrow(
      new Error("Invalid core range: garbage"),
    );
  });
});

describe("isValidCoreRange", () => {
  it.each([">=1.0.0", "^1.2.3", "~1.2.3", "=1.2.3", "1.2.3", "<1.0.0 >0.1.0"])(
    "accepts %j",
    (range) => {
      expect(isValidCoreRange(range)).toBe(true);
    },
  );

  it.each(["", "not a range", ">=", "1.2", "01.2.3"])("rejects %j", (range) => {
    expect(isValidCoreRange(range)).toBe(false);
  });
});

const version = fc.tuple(
  fc.nat({ max: 999 }),
  fc.nat({ max: 999 }),
  fc.nat({ max: 999 }),
);

describe("core range invariants", () => {
  test.prop([version])(
    "tilde accepts its base and rejects the next minor",
    ([major, minor, patch]) => {
      const range = `~${major}.${minor}.${patch}`;
      expect(satisfiesCoreRange(`${major}.${minor}.${patch}`, range)).toBe(
        true,
      );
      expect(satisfiesCoreRange(`${major}.${minor + 1}.0`, range)).toBe(false);
    },
  );

  test.prop([version])(
    "caret accepts its base and rejects the first incompatible version",
    ([major, minor, patch]) => {
      const range = `^${major}.${minor}.${patch}`;
      const base = `${major}.${minor}.${patch}`;
      let upper = `0.0.${patch + 1}`;
      if (major > 0) {
        upper = `${major + 1}.0.0`;
      } else if (minor > 0) {
        upper = `0.${minor + 1}.0`;
      }
      expect(satisfiesCoreRange(base, range)).toBe(true);
      expect(satisfiesCoreRange(upper, range)).toBe(false);
    },
  );

  test.prop([
    version,
    fc.constantFrom(">=", ">", "<=", "<", "=", "^", "~", ""),
  ])("any generated comparator is a valid range", ([a, b, c], operator) => {
    expect(isValidCoreRange(`${operator}${a}.${b}.${c}`)).toBe(true);
  });
});
