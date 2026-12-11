import { describe, expect, it } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import { nextTabIndex } from "../tabs";

describe("nextTabIndex", () => {
  it("moves right by one", () => {
    expect(nextTabIndex(0, "ArrowRight", 10)).toBe(1);
    expect(nextTabIndex(4, "ArrowRight", 10)).toBe(5);
  });

  it("wraps from the last tab to the first on ArrowRight", () => {
    expect(nextTabIndex(9, "ArrowRight", 10)).toBe(0);
  });

  it("moves left by one", () => {
    expect(nextTabIndex(5, "ArrowLeft", 10)).toBe(4);
    expect(nextTabIndex(1, "ArrowLeft", 10)).toBe(0);
  });

  it("wraps from the first tab to the last on ArrowLeft", () => {
    expect(nextTabIndex(0, "ArrowLeft", 10)).toBe(9);
  });

  it("jumps to the first tab on Home", () => {
    expect(nextTabIndex(6, "Home", 10)).toBe(0);
    expect(nextTabIndex(0, "Home", 10)).toBe(0);
  });

  it("jumps to the last tab on End", () => {
    expect(nextTabIndex(3, "End", 10)).toBe(9);
    expect(nextTabIndex(9, "End", 10)).toBe(9);
  });

  it("returns null for keys that do not move", () => {
    expect(nextTabIndex(3, "ArrowUp", 10)).toBeNull();
    expect(nextTabIndex(3, "ArrowDown", 10)).toBeNull();
    expect(nextTabIndex(3, "Enter", 10)).toBeNull();
    expect(nextTabIndex(3, "a", 10)).toBeNull();
    expect(nextTabIndex(3, "", 10)).toBeNull();
  });

  it("stays on the only tab", () => {
    expect(nextTabIndex(0, "ArrowRight", 1)).toBe(0);
    expect(nextTabIndex(0, "ArrowLeft", 1)).toBe(0);
    expect(nextTabIndex(0, "End", 1)).toBe(0);
  });

  propTest.prop([
    fc.integer({ min: 1, max: 50 }),
    fc.nat(49),
    fc.constantFrom("ArrowRight", "ArrowLeft", "Home", "End"),
  ])("always lands inside the tab list", (count, rawCurrent, key) => {
    const current = rawCurrent % count;
    const result = nextTabIndex(current, key, count);
    expect(result).not.toBeNull();
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThan(count);
  });

  propTest.prop([fc.integer({ min: 1, max: 50 }), fc.nat(49)])(
    "ArrowRight then ArrowLeft returns to the same tab",
    (count, rawCurrent) => {
      const current = rawCurrent % count;
      const right = nextTabIndex(current, "ArrowRight", count) as number;
      expect(nextTabIndex(right, "ArrowLeft", count)).toBe(current);
    },
  );
});
