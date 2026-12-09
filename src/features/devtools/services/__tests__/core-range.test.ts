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

describe("satisfiesCoreRange multi-digit components and trailing characters", () => {
  it.each([
    ["0.62.10", ">=0.62.9", true],
    ["0.62.9", ">=0.62.10", false],
    ["0.100.0", ">=0.62.9", true],
    ["0.100.0", "^0.100.0", true],
    ["0.100.5", "^0.100.0", true],
    ["0.101.0", "^0.100.0", false],
    ["0.99.9", "^0.100.0", false],
    ["10.0.0", ">=9.9.9", true],
    ["10.0.0", "<10.0.0", false],
    ["9.99.99", "<10.0.0", true],
    ["10.2.3", "^10.2.3", true],
    ["10.9.0", "^10.2.3", true],
    ["11.0.0", "^10.2.3", false],
    ["0.62.19", "~0.62.10", true],
    ["0.63.0", "~0.62.10", false],
    ["12.34.56", "=12.34.56", true],
    ["12.34.57", "=12.34.56", false],
    ["0.1.100", "<0.1.1000", true],
  ])("%s against %s is %s", (version, range, expected) => {
    expect(satisfiesCoreRange(version, range)).toBe(expected);
  });

  it.each([
    [">=0.61.0x"],
    [">=0.61.0 extra"],
    [">=0.61.0-beta"],
    ["x>=0.61.0"],
    [">=0.61.0."],
    ["^0.61.0x"],
    ["0.61.4x"],
  ])("treats the range %j as not satisfied", (range) => {
    expect(satisfiesCoreRange("0.61.4", range)).toBe(false);
  });

  it("reads the leading numeric version of a core version with a suffix", () => {
    expect(satisfiesCoreRange("0.62.10-beta.1", ">=0.62.10")).toBe(true);
    expect(satisfiesCoreRange("0.62.10-beta.1", "<0.62.10")).toBe(false);
  });

  it("rejects a core version with leading characters", () => {
    expect(satisfiesCoreRange("x0.62.10", ">=0.0.0")).toBe(false);
  });
});
