import { describe, expect, it } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import {
  DEFAULT_SHORTCUT,
  isEditableTarget,
  matchesShortcut,
} from "../shortcut";

const altShiftG = {
  altKey: true,
  shiftKey: true,
  ctrlKey: false,
  metaKey: false,
  code: "KeyG",
};

describe("matchesShortcut", () => {
  it("has Alt+Shift+G as the default", () => {
    expect(DEFAULT_SHORTCUT).toBe("Alt+Shift+G");
  });

  it("matches Alt+Shift+KeyG", () => {
    expect(matchesShortcut(altShiftG, "Alt+Shift+G")).toBe(true);
  });

  it("rejects the chord with ctrl held", () => {
    expect(
      matchesShortcut({ ...altShiftG, ctrlKey: true }, "Alt+Shift+G"),
    ).toBe(false);
  });

  it("rejects the chord with meta held", () => {
    expect(
      matchesShortcut({ ...altShiftG, metaKey: true }, "Alt+Shift+G"),
    ).toBe(false);
  });

  it("rejects another key", () => {
    expect(matchesShortcut({ ...altShiftG, code: "KeyH" }, "Alt+Shift+G")).toBe(
      false,
    );
  });

  it("rejects the chord without shift", () => {
    expect(
      matchesShortcut({ ...altShiftG, shiftKey: false }, "Alt+Shift+G"),
    ).toBe(false);
  });

  it("rejects the chord without alt", () => {
    expect(
      matchesShortcut({ ...altShiftG, altKey: false }, "Alt+Shift+G"),
    ).toBe(false);
  });

  it("matches by physical code even when the typed character differs", () => {
    expect(matchesShortcut({ ...altShiftG, code: "KeyG" }, "Alt+Shift+G")).toBe(
      true,
    );
  });

  it("honours a custom shortcut", () => {
    expect(matchesShortcut({ ...altShiftG, code: "KeyH" }, "Alt+Shift+H")).toBe(
      true,
    );
    expect(matchesShortcut(altShiftG, "Alt+Shift+H")).toBe(false);
  });

  propTest.prop([
    fc.constantFrom("KeyA", "KeyZ", "Digit1", "Space", "Enter", "KeyF"),
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
  ])(
    "never matches the default chord on a different key",
    (code, a, s, c, m) => {
      expect(
        matchesShortcut(
          { altKey: a, shiftKey: s, ctrlKey: c, metaKey: m, code },
          "Alt+Shift+G",
        ),
      ).toBe(false);
    },
  );
});

describe("isEditableTarget", () => {
  const target = (
    tagName: string,
    isContentEditable = false,
    insideConsole = false,
  ) => ({
    tagName,
    isContentEditable,
    closest: () => (insideConsole ? {} : null),
  });

  it("is true for INPUT, TEXTAREA and SELECT", () => {
    expect(isEditableTarget(target("INPUT"))).toBe(true);
    expect(isEditableTarget(target("TEXTAREA"))).toBe(true);
    expect(isEditableTarget(target("SELECT"))).toBe(true);
  });

  it("is true for a contenteditable element outside the console", () => {
    expect(isEditableTarget(target("DIV", true))).toBe(true);
  });

  it("is false for a contenteditable element inside the console", () => {
    expect(isEditableTarget(target("DIV", true, true))).toBe(false);
  });

  it("is false for a button", () => {
    expect(isEditableTarget(target("BUTTON"))).toBe(false);
  });

  it("is false for a plain div", () => {
    expect(isEditableTarget(target("DIV"))).toBe(false);
  });
});
