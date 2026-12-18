import { describe, expect, it } from "vitest";
import { addCatalogEntries } from "../templates/extension-points.js";

describe("addCatalogEntries", () => {
  it("starts a catalogue with an experimental module entry and an experimental nav item", () => {
    expect(
      addCatalogEntries(null, {
        feature: "notes",
        nav: { "notes.home": "Notes link in the sidebar" },
      }),
    ).toBe(
      '{\n  "stability": "experimental",\n  "description": "Notes",\n  "nav": {\n    "notes.home": {\n      "stability": "experimental",\n      "description": "Notes link in the sidebar"\n    }\n  }\n}\n',
    );
  });

  it("starts a catalogue without a nav key when no nav item is given", () => {
    expect(addCatalogEntries(null, { feature: "notes" })).toBe(
      '{\n  "stability": "experimental",\n  "description": "Notes"\n}\n',
    );
  });

  it("describes the module with the display name of a hyphenated feature", () => {
    expect(
      JSON.parse(addCatalogEntries(null, { feature: "time-off" })),
    ).toEqual({ stability: "experimental", description: "Time off" });
  });

  it("keeps existing entries and texts and adds only the missing command entry", () => {
    const previous = `${JSON.stringify(
      {
        stability: "stable",
        description: "My notes module",
        nav: {
          "notes.home": { stability: "stable", description: "Mine" },
        },
      },
      null,
      2,
    )}\n`;
    const next = addCatalogEntries(previous, {
      feature: "notes",
      nav: { "notes.home": "Notes link in the sidebar" },
      commands: { "notes.create-note": "Creates a note" },
    });
    expect(JSON.parse(next)).toEqual({
      stability: "stable",
      description: "My notes module",
      nav: { "notes.home": { stability: "stable", description: "Mine" } },
      commands: {
        "notes.create-note": {
          stability: "experimental",
          description: "Creates a note",
        },
      },
    });
    expect(next.endsWith("}\n")).toBe(true);
  });
});
