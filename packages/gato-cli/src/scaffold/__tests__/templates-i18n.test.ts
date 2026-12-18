import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { addMessages } from "../templates/i18n.js";

const PATH = "src/features/notes/i18n/en.json";

const NOTES = { nav: "Notes", title: "Notes", empty: "No notes yet" };

describe("addMessages", () => {
  it("writes a new file with the messages in order, two-space JSON and a final newline", () => {
    expect(addMessages(null, PATH, NOTES)).toEqual({
      next: '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n',
      skipped: [],
    });
  });

  it("keeps an existing text that differs, adds the missing keys and reports the kept one", () => {
    const result = addMessages('{\n  "title": "My notes"\n}\n', PATH, NOTES);
    expect(JSON.parse(result.next)).toEqual({
      title: "My notes",
      nav: "Notes",
      empty: "No notes yet",
    });
    expect(result.next.endsWith("}\n")).toBe(true);
    expect(result.next).toContain('\n  "title": "My notes"');
    expect(result.skipped).toEqual([
      { path: PATH, reason: 'key title has different text: kept "My notes"' },
    ]);
  });

  it("reports nothing when an existing key already has the same text", () => {
    const result = addMessages('{\n  "title": "Notes"\n}\n', PATH, NOTES);
    expect(JSON.parse(result.next)).toEqual(NOTES);
    expect(result.skipped).toEqual([]);
  });

  it("keeps keys the messages do not name", () => {
    const result = addMessages(
      '{\n  "custom": "Mine",\n  "nav": "Notes"\n}\n',
      PATH,
      NOTES,
    );
    expect(JSON.parse(result.next)).toEqual({
      custom: "Mine",
      nav: "Notes",
      title: "Notes",
      empty: "No notes yet",
    });
    expect(result.skipped).toEqual([]);
  });

  it("adds missing nested keys next to existing ones and keeps a differing nested text", () => {
    const result = addMessages(
      '{\n  "errors": {\n    "create-note-failed": "Mine"\n  }\n}\n',
      PATH,
      {
        errors: {
          "create-note-failed": "Could not create note",
          "create-note-invalid": "Check the entered data",
        },
      },
    );
    expect(JSON.parse(result.next)).toEqual({
      errors: {
        "create-note-failed": "Mine",
        "create-note-invalid": "Check the entered data",
      },
    });
    expect(result.skipped).toEqual([
      {
        path: PATH,
        reason: 'key errors.create-note-failed has different text: kept "Mine"',
      },
    ]);
  });

  it("keeps an existing text where the messages bring a nested group and reports it", () => {
    const result = addMessages('{\n  "errors": "x"\n}\n', PATH, {
      errors: { a: "A" },
    });
    expect(JSON.parse(result.next)).toEqual({ errors: "x" });
    expect(result.skipped).toEqual([
      { path: PATH, reason: 'key errors has different text: kept "x"' },
    ]);
  });

  it("keeps an existing nested group where the messages bring a text", () => {
    const result = addMessages('{\n  "nav": {\n    "a": "b"\n  }\n}\n', PATH, {
      nav: "Notes",
    });
    expect(JSON.parse(result.next)).toEqual({ nav: { a: "b" } });
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]?.path).toBe(PATH);
  });

  it("returns the same bytes when every message is already there", () => {
    const existing =
      '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n';
    expect(addMessages(existing, PATH, NOTES)).toEqual({
      next: existing,
      skipped: [],
    });
  });

  const messageKey = fc.stringMatching(/^[a-z][a-z-]{0,11}$/);
  const messages = fc.dictionary(messageKey, fc.string(), { maxKeys: 6 });

  test.prop([messages, messages])(
    "never changes an existing text and always holds every message key",
    (previous, added) => {
      const result = addMessages(
        `${JSON.stringify(previous, null, 2)}\n`,
        PATH,
        added,
      );
      const merged = JSON.parse(result.next) as Record<string, string>;
      for (const [key, text] of Object.entries(previous)) {
        expect(merged[key]).toBe(text);
      }
      for (const key of Object.keys(added)) {
        expect(Object.hasOwn(merged, key)).toBe(true);
      }
    },
  );

  test.prop([messages])(
    "is idempotent: a second run over its own output changes nothing and skips nothing",
    (added) => {
      const first = addMessages(null, PATH, added);
      expect(addMessages(first.next, PATH, added)).toEqual({
        next: first.next,
        skipped: [],
      });
    },
  );
});
