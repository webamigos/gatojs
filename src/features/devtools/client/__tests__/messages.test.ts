import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

const leafKeys = (value: unknown, prefix = ""): string[] => {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix === "" ? key : `${prefix}.${key}`),
  );
};

describe("dev console messages", () => {
  it("has the same keys in pl and en", () => {
    expect(leafKeys(pl).sort()).toEqual(leafKeys(en).sort());
  });

  it("is not empty", () => {
    expect(leafKeys(en).length).toBeGreaterThan(0);
  });

  it("has no empty strings", () => {
    const emptyKeys = (value: unknown, prefix = ""): string[] => {
      if (typeof value === "string") {
        return value === "" ? [prefix] : [];
      }
      if (typeof value !== "object" || value === null) {
        return [];
      }
      return Object.entries(value).flatMap(([key, child]) =>
        emptyKeys(child, prefix === "" ? key : `${prefix}.${key}`),
      );
    };
    expect(emptyKeys(pl)).toEqual([]);
    expect(emptyKeys(en)).toEqual([]);
  });
});

describe("dev console stream messages", () => {
  const expected = {
    en: {
      "button.statusError": "New errors",
      "button.statusHint": "New hints",
      "panel.pause": "Pause collecting",
      "panel.resume": "Resume collecting",
      "panel.clear": "Clear entries",
      "panel.thisPageOnly": "This page only",
    },
    pl: {
      "button.statusError": "Nowe błędy",
      "button.statusHint": "Nowe podpowiedzi",
      "panel.pause": "Wstrzymaj zbieranie",
      "panel.resume": "Wznów zbieranie",
      "panel.clear": "Wyczyść wpisy",
      "panel.thisPageOnly": "Tylko ta strona",
    },
  };

  const valueAt = (messages: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>(
        (node, key) => (node as Record<string, unknown> | undefined)?.[key],
        messages,
      );

  it.each(Object.entries(expected.en))("en %s", (path, text) => {
    expect(valueAt(en, path)).toBe(text);
  });

  it.each(Object.entries(expected.pl))("pl %s", (path, text) => {
    expect(valueAt(pl, path)).toBe(text);
  });
});
