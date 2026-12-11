import { describe, expect, it } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import {
  DEFAULT_SHORTCUT,
  isEditableTarget,
  matchesShortcut,
  shortcutFromEvent,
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

describe("matchesShortcut notation", () => {
  const press = (code: string, modifiers: Partial<typeof altShiftG> = {}) => ({
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    code,
    ...modifiers,
  });

  it("accepts lowercase notation", () => {
    expect(matchesShortcut(altShiftG, "alt+shift+g")).toBe(true);
  });

  it("accepts a digit key", () => {
    expect(matchesShortcut(press("Digit1", { altKey: true }), "Alt+1")).toBe(
      true,
    );
    expect(matchesShortcut(press("Digit2", { altKey: true }), "Alt+1")).toBe(
      false,
    );
    expect(matchesShortcut(press("KeyA", { altKey: true }), "Alt+1")).toBe(
      false,
    );
  });

  it("accepts a named key such as F2", () => {
    expect(matchesShortcut(press("F2", { ctrlKey: true }), "Ctrl+F2")).toBe(
      true,
    );
  });

  it("does not match Ctrl+K when alt is also held", () => {
    expect(
      matchesShortcut(press("KeyK", { ctrlKey: true, altKey: true }), "Ctrl+K"),
    ).toBe(false);
    expect(matchesShortcut(press("KeyK", { ctrlKey: true }), "Ctrl+K")).toBe(
      true,
    );
  });

  it.each([
    ["option", "altKey"],
    ["ctrl", "ctrlKey"],
    ["control", "ctrlKey"],
    ["meta", "metaKey"],
    ["cmd", "metaKey"],
    ["command", "metaKey"],
    ["alt", "altKey"],
    ["shift", "shiftKey"],
  ] as const)("treats %s as the %s modifier", (alias, flag) => {
    expect(matchesShortcut(press("KeyK", { [flag]: true }), `${alias}+K`)).toBe(
      true,
    );
    expect(matchesShortcut(press("KeyK"), `${alias}+K`)).toBe(false);
  });

  it("never matches an empty event code", () => {
    expect(matchesShortcut({ ...altShiftG, code: "" }, "Alt+Shift+")).toBe(
      false,
    );
    expect(matchesShortcut({ ...altShiftG, code: "" }, "Alt+Shift")).toBe(
      false,
    );
  });
});

describe("shortcutFromEvent", () => {
  const event = (code: string, modifiers: Partial<typeof altShiftG> = {}) => ({
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    code,
    ...modifiers,
  });

  it("writes Alt+Shift+KeyG as Alt+Shift+G", () => {
    expect(shortcutFromEvent(altShiftG)).toBe("Alt+Shift+G");
  });

  it("writes a digit without the Digit prefix", () => {
    expect(shortcutFromEvent(event("Digit5", { altKey: true }))).toBe("Alt+5");
  });

  it("passes a named key through", () => {
    expect(shortcutFromEvent(event("F2", { ctrlKey: true }))).toBe("Ctrl+F2");
  });

  it("orders modifiers Ctrl, Alt, Shift, Meta", () => {
    expect(
      shortcutFromEvent(
        event("KeyK", {
          metaKey: true,
          shiftKey: true,
          altKey: true,
          ctrlKey: true,
        }),
      ),
    ).toBe("Ctrl+Alt+Shift+Meta+K");
  });

  it("gives null for a modifier key pressed alone", () => {
    expect(shortcutFromEvent(event("AltLeft", { altKey: true }))).toBeNull();
    expect(
      shortcutFromEvent(event("ShiftRight", { shiftKey: true })),
    ).toBeNull();
    expect(
      shortcutFromEvent(event("ControlLeft", { ctrlKey: true })),
    ).toBeNull();
    expect(shortcutFromEvent(event("MetaLeft", { metaKey: true }))).toBeNull();
  });

  it("gives null without a modifier", () => {
    expect(shortcutFromEvent(event("KeyG"))).toBeNull();
  });

  it("gives null for an empty code", () => {
    expect(shortcutFromEvent(event("", { altKey: true }))).toBeNull();
  });

  propTest.prop([
    fc.constantFrom("KeyA", "KeyG", "KeyZ", "Digit0", "Digit9", "F2", "Space"),
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
  ])("round-trips through matchesShortcut", (code, a, s, c, m) => {
    const pressed = {
      altKey: a,
      shiftKey: s,
      ctrlKey: c,
      metaKey: m,
      code,
    };
    const written = shortcutFromEvent(pressed);
    if (written === null) {
      expect(a || s || c || m).toBe(false);
    } else {
      expect(matchesShortcut(pressed, written)).toBe(true);
    }
  });
});

describe("isEditableTarget inside the console", () => {
  it("looks for the console marker when deciding about contenteditable", () => {
    const selectors: string[] = [];
    const insideConsole = {
      tagName: "DIV",
      isContentEditable: true,
      closest: (selector: string) => {
        selectors.push(selector);
        return selector === "[data-gato-devtools]" ? {} : null;
      },
    };

    expect(isEditableTarget(insideConsole)).toBe(false);
    expect(selectors).toEqual(["[data-gato-devtools]"]);
  });

  it("is false for a non-editable element outside the console", () => {
    expect(
      isEditableTarget({
        tagName: "DIV",
        isContentEditable: false,
        closest: () => null,
      }),
    ).toBe(false);
  });
});

describe("shortcut code anchoring", () => {
  const withAlt = (code: string) => ({
    altKey: true,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    code,
  });

  it("keeps a code that only contains a key code as it is", () => {
    expect(shortcutFromEvent(withAlt("KeyGG"))).toBe("Alt+KeyGG");
    expect(shortcutFromEvent(withAlt("XKeyG"))).toBe("Alt+XKeyG");
    expect(shortcutFromEvent(withAlt("Digit55"))).toBe("Alt+Digit55");
    expect(shortcutFromEvent(withAlt("XDigit5"))).toBe("Alt+XDigit5");
  });

  it("does not take a longer code for a modifier key", () => {
    expect(shortcutFromEvent(withAlt("AltLeftX"))).toBe("Alt+AltLeftX");
    expect(shortcutFromEvent(withAlt("XAltLeft"))).toBe("Alt+XAltLeft");
  });

  it("matches a multi-digit key name by its code", () => {
    expect(matchesShortcut(withAlt("12"), "Alt+12")).toBe(true);
    expect(matchesShortcut(withAlt("Digit12"), "Alt+12")).toBe(false);
  });
});
