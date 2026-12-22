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

  it("adds an experimental event entry between the nav and the commands of a new catalogue", () => {
    expect(
      addCatalogEntries(null, {
        feature: "notes",
        nav: { "notes.home": "Notes link in the sidebar" },
        commands: { "notes.create-note": "Create note" },
        events: { "notes.created": "Note created" },
      }),
    ).toBe(
      '{\n  "stability": "experimental",\n  "description": "Notes",\n  "nav": {\n    "notes.home": {\n      "stability": "experimental",\n      "description": "Notes link in the sidebar"\n    }\n  },\n  "events": {\n    "notes.created": {\n      "stability": "experimental",\n      "description": "Note created"\n    }\n  },\n  "commands": {\n    "notes.create-note": {\n      "stability": "experimental",\n      "description": "Create note"\n    }\n  }\n}\n',
    );
  });

  it("keeps an existing event entry, its stability and its text", () => {
    const previous =
      '{ "stability": "stable", "description": "Mine", "events": { "notes.created": { "stability": "stable", "description": "Mine too" } } }';

    expect(
      JSON.parse(
        addCatalogEntries(previous, {
          feature: "notes",
          events: {
            "notes.created": "Note created",
            "notes.deleted": "Note deleted",
          },
        }),
      ),
    ).toEqual({
      stability: "stable",
      description: "Mine",
      events: {
        "notes.created": { stability: "stable", description: "Mine too" },
        "notes.deleted": {
          stability: "experimental",
          description: "Note deleted",
        },
      },
    });
  });
});
