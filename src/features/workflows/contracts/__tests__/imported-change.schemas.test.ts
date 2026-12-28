import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the contract must not load the database client");
});

vi.mock("@/generated/prisma/client", () => {
  throw new Error("the contract must not load the generated client");
});

import {
  importedChangeSchema,
  importedHistorySchema,
} from "../imported-change.schemas";

const change = {
  from: null,
  to: "approved",
  at: new Date("2020-01-02T00:00:00.000Z"),
  author: null,
};

function acceptsChange(overrides: Record<string, unknown>): boolean {
  return importedChangeSchema.safeParse({ ...change, ...overrides }).success;
}

function historyOf(size: number) {
  return Array.from({ length: size }, () => change);
}

const BIDI_CONTROLS: [string, string][] = [
  ["U+202A", "\u202A"],
  ["U+202B", "\u202B"],
  ["U+202C", "\u202C"],
  ["U+202D", "\u202D"],
  ["U+202E", "\u202E"],
  ["U+2066", "\u2066"],
  ["U+2067", "\u2067"],
  ["U+2068", "\u2068"],
  ["U+2069", "\u2069"],
];

describe("the date of an imported change", () => {
  it("can be 1900-01-01 at midnight UTC", () => {
    expect(
      importedChangeSchema.parse({
        ...change,
        at: new Date("1900-01-01T00:00:00.000Z"),
      }).at,
    ).toEqual(new Date("1900-01-01T00:00:00.000Z"));
  });

  it.each([
    ["a millisecond before 1900", new Date("1899-12-31T23:59:59.999Z")],
    ["the year 1", new Date("0001-01-01T00:00:00.000Z")],
    ["before the range of the database", new Date(-8e15)],
  ])("cannot be %s", (_what, at) => {
    expect(acceptsChange({ at })).toBe(false);
  });
});

describe("the size of an imported history", () => {
  it("can be 1,000 changes", () => {
    expect(importedHistorySchema.safeParse(historyOf(1_000)).success).toBe(
      true,
    );
  });

  it("cannot be 1,001 changes", () => {
    expect(importedHistorySchema.safeParse(historyOf(1_001)).success).toBe(
      false,
    );
  });
});

describe("blank and padded text of an imported change", () => {
  it("stores a blank author as empty", () => {
    expect(importedChangeSchema.parse({ ...change, author: "  " }).author).toBe(
      null,
    );
  });

  it("stores a blank reason as empty", () => {
    expect(importedChangeSchema.parse({ ...change, reason: "  " }).reason).toBe(
      null,
    );
  });

  it("drops the spaces around an author", () => {
    expect(
      importedChangeSchema.parse({ ...change, author: "  A. Jones  " }).author,
    ).toBe("A. Jones");
  });

  it("drops the spaces around a reason", () => {
    expect(
      importedChangeSchema.parse({ ...change, reason: "  paid late  " }).reason,
    ).toBe("paid late");
  });

  it("accepts an author of 200 characters inside spaces", () => {
    expect(
      importedChangeSchema.parse({
        ...change,
        author: `  ${"a".repeat(200)}  `,
      }).author,
    ).toHaveLength(200);
  });
});

describe("the author of an imported change", () => {
  it.each([
    ["a new line", "A.\nJones"],
    ["a tab", "A.\tJones"],
    ["a carriage return", "A.\rJones"],
    ["a bell", "A.\u0007Jones"],
    ["a delete", "A.\u007FJones"],
    ["a next line", "A.\u0085Jones"],
    ["a right-to-left override", "A. Jones\u202Eevil"],
  ])("cannot contain %s", (_what, author) => {
    expect(acceptsChange({ author })).toBe(false);
  });

  it.each(BIDI_CONTROLS)(
    "cannot contain the bidi control %s",
    (_code, control) => {
      expect(acceptsChange({ author: `A.${control}Jones` })).toBe(false);
    },
  );

  it("keeps letters of any language", () => {
    expect(
      importedChangeSchema.parse({ ...change, author: "Zoë Łódź-Ångström" })
        .author,
    ).toBe("Zoë Łódź-Ångström");
  });

  test.prop([
    fc.string({ unit: "grapheme-ascii", minLength: 1, maxLength: 100 }),
    fc.constantFrom(
      ...BIDI_CONTROLS.map(([, control]) => control),
      "\n",
      "\t",
      "\u0001",
      "\u001F",
    ),
  ])("is refused with a control inside any printable name", (name, control) => {
    expect(acceptsChange({ author: `A${name}${control}${name}Z` })).toBe(false);
  });

  test.prop([fc.string({ unit: "grapheme-ascii", maxLength: 198 })])(
    "is accepted as printable text",
    (name) => {
      expect(acceptsChange({ author: `A${name}Z` })).toBe(true);
    },
  );
});

describe("the reason of an imported change", () => {
  it("keeps new lines and tabs", () => {
    expect(
      importedChangeSchema.parse({ ...change, reason: "Late\n\tpaid twice" })
        .reason,
    ).toBe("Late\n\tpaid twice");
  });

  it.each([
    ["a carriage return", "Late\rpaid"],
    ["a bell", "Late\u0007paid"],
    ["an escape", "Late\u001Bpaid"],
    ["a delete", "Late\u007Fpaid"],
    ["a right-to-left isolate", "Late\u2067paid"],
  ])("cannot contain %s", (_what, reason) => {
    expect(acceptsChange({ reason })).toBe(false);
  });

  it.each(BIDI_CONTROLS)(
    "cannot contain the bidi control %s",
    (_code, control) => {
      expect(acceptsChange({ reason: `Late${control}paid` })).toBe(false);
    },
  );
});
