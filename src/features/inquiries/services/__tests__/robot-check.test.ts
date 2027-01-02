import { describe, expect, it } from "vitest";
import { isRobot } from "../robot-check";

const NOW = 1_804_000_000_000;

describe("a sender of a form", () => {
  it.each([
    ["exactly 3000 ms", 1_803_999_997_000],
    ["3001 ms", 1_803_999_996_999],
    ["an hour", 1_803_996_400_000],
  ])("is a person %s after opening", (_label, openedAt) => {
    expect(isRobot({ trap: "", openedAt, now: NOW })).toBe(false);
  });

  it.each([
    ["at the moment of opening", 1_804_000_000_000],
    ["1 second after opening", 1_803_999_999_000],
    ["2999 ms after opening", 1_803_999_997_001],
    ["before opening", 1_804_000_000_001],
    ["an hour before opening", 1_804_003_600_000],
  ])("is a robot %s", (_label, openedAt) => {
    expect(isRobot({ trap: "", openedAt, now: NOW })).toBe(true);
  });

  it.each(["https://spam.example", "0", " "])(
    "is a robot with %j in the hidden field, also after an hour",
    (trap) => {
      expect(isRobot({ trap, openedAt: 1_803_996_400_000, now: NOW })).toBe(
        true,
      );
    },
  );
});
