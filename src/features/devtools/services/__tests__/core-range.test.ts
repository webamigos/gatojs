// @vitest-environment node
import { describe, expect, it } from "vitest";
import { satisfiesCoreRange } from "../core-range";

describe("satisfiesCoreRange comparison operators", () => {
  it.each([
    ["0.61.0", ">=0.61.0", true],
    ["0.61.1", ">=0.61.0", true],
    ["0.60.9", ">=0.61.0", false],
    ["1.0.0", ">=0.61.0", true],
    ["0.62.0", ">=0.61.5", true],
    ["0.61.4", ">=0.61.5", false],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    ["0.61.1", ">0.61.0", true],
    ["0.61.0", ">0.61.0", false],
    ["0.60.9", ">0.61.0", false],
    ["0.62.0", ">0.61.9", true],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    ["0.61.0", "<=0.61.0", true],
    ["0.60.9", "<=0.61.0", true],
    ["0.61.1", "<=0.61.0", false],
    ["0.62.0", "<=0.61.9", false],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    ["0.60.9", "<0.61.0", true],
    ["0.61.0", "<0.61.0", false],
    ["0.61.1", "<0.61.0", false],
    ["0.59.9", "<0.60.0", true],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    ["0.61.4", "=0.61.4", true],
    ["0.61.5", "=0.61.4", false],
    ["0.61.3", "=0.61.4", false],
    ["0.62.4", "=0.61.4", false],
    ["0.61.4", "0.61.4", true],
    ["0.61.5", "0.61.4", false],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });
});

describe("satisfiesCoreRange caret", () => {
  it.each([
    ["0.62.0", "^0.62.0", true],
    ["0.62.9", "^0.62.0", true],
    ["0.63.0", "^0.62.0", false],
    ["0.61.9", "^0.62.0", false],
    ["1.2.3", "^1.2.3", true],
    ["1.9.0", "^1.2.3", true],
    ["2.0.0", "^1.2.3", false],
    ["1.2.2", "^1.2.3", false],
    ["0.0.3", "^0.0.3", true],
    ["0.0.4", "^0.0.3", false],
    ["0.0.2", "^0.0.3", false],
    ["0.1.0", "^0.0.3", false],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });
});

describe("satisfiesCoreRange tilde", () => {
  it.each([
    ["0.62.1", "~0.62.1", true],
    ["0.62.9", "~0.62.1", true],
    ["0.62.0", "~0.62.1", false],
    ["0.63.0", "~0.62.1", false],
    ["1.2.3", "~1.2.3", true],
    ["1.2.99", "~1.2.3", true],
    ["1.3.0", "~1.2.3", false],
    ["2.2.3", "~1.2.3", false],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });
});

describe("satisfiesCoreRange compound and invalid input", () => {
  it.each([
    ["0.62.0", ">=0.61.0 <0.63.0", true],
    ["0.63.0", ">=0.61.0 <0.63.0", false],
    ["0.60.0", ">=0.61.0 <0.63.0", false],
    ["0.62.0", ">=0.61.0   <0.63.0", true],
    ["0.62.0", "  >=0.61.0  ", true],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    ["latest"],
    [">=0.61"],
    ["^x.y.z"],
    [">=>0.61.0"],
    ["0.61.0.1"],
    [""],
  ])("treats the range %j as not satisfied", (range) => {
    expect(satisfiesCoreRange("0.61.4", range)).toBe(false);
  });

  it("is not satisfied when one comparator of a compound range is invalid", () => {
    expect(satisfiesCoreRange("0.62.0", ">=0.61.0 nonsense")).toBe(false);
  });

  it.each([["not-a-version"], [""], ["0.61"], ["v0.61.4"]])(
    "treats the core version %j as not satisfying any range",
    (version) => {
      expect(satisfiesCoreRange(version, ">=0.0.0")).toBe(false);
    },
  );
});
