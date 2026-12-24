import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});

vi.mock("@/generated/prisma/client", () => {
  throw new Error("a definition must not load the generated client");
});

import { defineNumbering } from "../define-numbering";
import { renderNumber } from "../services/number-format";

interface LooseDefinition {
  key: string;
  model?: string;
  field?: string;
  format: string;
  reset: "monthly" | "yearly" | "never";
  yearStartsIn?: number;
  manual?: "format" | "free";
}

const defineLoosely = defineNumbering as unknown as (
  definition: LooseDefinition,
) => ReturnType<typeof defineNumbering>;

function define(definition: LooseDefinition) {
  return defineLoosely({
    model: "OrganizationModuleSetup",
    field: "moduleKey",
    ...definition,
  });
}

function definitionError(definition: LooseDefinition): string {
  try {
    define(definition);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "accepted";
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("defineNumbering", () => {
  it("returns a frozen definition without loading the database", () => {
    expect(
      Object.isFrozen(
        define({ key: "requests.frozen", format: "REQ/{n}", reset: "never" }),
      ),
    ).toBe(true);
  });

  it.each([
    ["requests.no-counter", "REQ/{MM}/{YYYY}"],
    ["requests.two-counters", "REQ/{n}/{n}/{MM}/{YYYY}"],
    ["requests.padded-twice", "REQ/{n}/{n:4}/{MM}/{YYYY}"],
  ])("refuses %s, format %s: one counter is needed", (key, format) => {
    expect(definitionError({ key, format, reset: "monthly" })).toBe(
      `numbering ${key}: the format needs {n} exactly once`,
    );
  });

  it.each([
    ["requests.month-missing", "REQ/{n}/{YYYY}"],
    ["requests.short-year-only", "REQ/{n}/{YY}"],
    ["requests.year-missing", "REQ/{n}/{MM}"],
    ["requests.fiscal-year-only", "REQ/{n}/{MM}/{FY}"],
  ])("refuses a monthly reset for %s, format %s", (key, format) => {
    expect(definitionError({ key, format, reset: "monthly" })).toBe(
      `numbering ${key}: a monthly reset needs {MM} and {YYYY} or {YY}`,
    );
  });

  it.each([
    ["requests.bare", "REQ/{n}"],
    ["requests.month-only", "REQ/{n}/{MM}"],
  ])("refuses a yearly reset for %s, format %s", (key, format) => {
    expect(definitionError({ key, format, reset: "yearly" })).toBe(
      `numbering ${key}: a yearly reset needs a year token`,
    );
  });

  it.each([
    [
      "requests.april",
      "REQ/{n}/{YYYY}",
      4,
      "numbering requests.april: a year that starts in month 4 needs {FY} or {FYE}",
    ],
    [
      "requests.february",
      "REQ/{n}/{MM}/{YY}",
      2,
      "numbering requests.february: a year that starts in month 2 needs {FY} or {FYE}",
    ],
    [
      "requests.december",
      "REQ/{n}/{YYYY}",
      12,
      "numbering requests.december: a year that starts in month 12 needs {FY} or {FYE}",
    ],
  ])(
    "refuses %s, format %s, when the year starts in month %i",
    (key, format, yearStartsIn, message) => {
      expect(
        definitionError({ key, format, reset: "yearly", yearStartsIn }),
      ).toBe(message);
    },
  );

  it.each([
    ["requests.ok-1", "{n}/{MM}/{YYYY}", "monthly", undefined],
    ["requests.ok-2", "{n}/{MM}/{YY}", "monthly", undefined],
    ["requests.ok-3", "{n}/{YYYY}", "yearly", undefined],
    ["requests.ok-4", "{n}/{YY}", "yearly", undefined],
    ["requests.ok-5", "{n}/{FY}", "yearly", undefined],
    ["requests.ok-6", "{n}/{FYE}", "yearly", 1],
    ["requests.ok-7", "{n}/{FY}", "yearly", 2],
    ["requests.ok-8", "{n}/{FYE}", "yearly", 12],
    ["requests.ok-9", "{n}", "never", undefined],
    ["requests.ok-10", "{n:1}", "never", undefined],
    ["requests.ok-11", "{n:9}", "never", undefined],
    ["requests.ok-12", "{n}/{YYYY}/{FY}", "yearly", 4],
  ] as const)(
    "accepts %s, format %s, with the reset %s and the year start %s",
    (key, format, reset, yearStartsIn) => {
      expect(definitionError({ key, format, reset, yearStartsIn })).toBe(
        "accepted",
      );
    },
  );

  it.each([
    ["requests.day", "REQ/{DD}/{n}", "{DD}"],
    ["requests.lower-case", "REQ/{mm}/{n}", "{mm}"],
    ["requests.inherited-name", "REQ/{constructor}/{n}", "{constructor}"],
    ["requests.no-width", "REQ/{n:0}", "{n:0}"],
    ["requests.wide", "REQ/{n:10}", "{n:10}"],
  ])("refuses %s, format %s: the token %s is unknown", (key, format, token) => {
    expect(definitionError({ key, format, reset: "never" })).toBe(
      `numbering ${key}: unknown token ${token}`,
    );
  });

  it.each([
    ["requests.open", "REQ{/{n}"],
    ["requests.close", "REQ}/{n}"],
    ["requests.open-at-the-end", "REQ/{n}{"],
    ["requests.doubled", "REQ/{{n}}"],
    ["requests.open-before-counter", "{x{n}"],
    ["requests.close-after-counter", "{n}x}"],
  ])("refuses the lone brace of %s, format %s", (key, format) => {
    expect(
      definitionError({ key, format, reset: "never" }).startsWith(
        `numbering ${key}: unknown token`,
      ),
    ).toBe(true);
  });

  it.each([
    ["requests.fiscal-month", "{n}/{MM}/{YYYY}/{FY}", "monthly"],
    ["requests.fiscal-never", "{n}/{FY}", "never"],
  ] as const)(
    "refuses a year start for %s, which has no yearly reset",
    (key, format, reset) => {
      expect(definitionError({ key, format, reset, yearStartsIn: 4 })).toBe(
        `numbering ${key}: yearStartsIn needs a yearly reset`,
      );
    },
  );

  it.each([
    ["requests.month-0", 0],
    ["requests.month-13", 13],
    ["requests.month-and-a-half", 1.5],
  ])("refuses the year start of %s: %d", (key, yearStartsIn) => {
    expect(
      definitionError({
        key,
        format: "{n}/{FY}",
        reset: "yearly",
        yearStartsIn,
      }),
    ).toBe(`numbering ${key}: yearStartsIn must be a month from 1 to 12`);
  });

  it.each([
    ["requests.long-1", 55, "{n}", "never"],
    ["requests.long-2", 55, "{n:4}", "never"],
    ["requests.long-3", 51, "{n}{MM}{YY}", "monthly"],
    ["requests.long-4", 51, "{n}{FYE}", "yearly"],
  ] as const)(
    "%s: %i fixed characters and %s give 64 characters; one more is refused",
    (key, fixed, tokens, reset) => {
      const accepted = define({
        key: `${key}-fits`,
        format: "x".repeat(fixed) + tokens,
        reset,
      });
      expect(
        renderNumber(accepted, { value: 999_999_999, day: "2027-01-05" }),
      ).toHaveLength(64);
      expect(
        definitionError({
          key,
          format: "x".repeat(fixed + 1) + tokens,
          reset,
        }),
      ).toBe(`numbering ${key}: a number can have at most 64 characters`);
    },
  );

  it.each([
    "requests",
    "requests.",
    ".request",
    "Requests requests.request",
    "requests.request!",
    "requests.request.line",
  ])("refuses the key %s", (key) => {
    expect(definitionError({ key, format: "{n}", reset: "never" })).toBe(
      `numbering ${key}: the key must look like <module>.<name>`,
    );
  });

  it.each([
    ["requests.leading-space", " REQ/{n}"],
    ["requests.trailing-space", "REQ/{n} "],
    ["requests.trailing-no-break-space", "REQ/{n}\u00a0"],
  ])("refuses the outer space of %s, format %j", (key, format) => {
    expect(definitionError({ key, format, reset: "never" })).toBe(
      `numbering ${key}: the format must not start or end with a space`,
    );
  });

  it("keeps a space inside the format", () => {
    const spaced = define({
      key: "requests.inner-space",
      format: "REQ {n} A",
      reset: "never",
    });

    expect(renderNumber(spaced, { value: 7, day: "2027-01-05" })).toBe(
      "REQ 7 A",
    );
  });

  it("accepts a module and a name with dashes in the key", () => {
    expect(
      definitionError({
        key: "sales-orders.credit-note",
        format: "{n}",
        reset: "never",
      }),
    ).toBe("accepted");
  });
});

describe("two definitions with one key", () => {
  const first = {
    model: "OrganizationModuleSetup",
    field: "moduleKey",
    format: "REQ/{n}",
    reset: "never",
  } as const;

  it.each([
    ["requests.other-model", { model: "Member" }],
    ["requests.other-field", { field: "moduleVersion" }],
    ["requests.other-format", { format: "R/{n}" }],
  ])("refuses %s", (key, change) => {
    define({ key, ...first });

    expect(definitionError({ key, ...first, ...change })).toBe(
      `numbering ${key}: two definitions use this key`,
    );
  });

  it.each([
    [
      "requests.other-reset",
      { format: "{n}/{MM}/{YYYY}", reset: "monthly" },
      { format: "{n}/{MM}/{YYYY}", reset: "yearly" },
    ],
    [
      "requests.other-year-start",
      { format: "{n}/{FY}", reset: "yearly" },
      { format: "{n}/{FY}", reset: "yearly", yearStartsIn: 4 },
    ],
    [
      "requests.other-manual",
      { format: "{n}", reset: "never" },
      { format: "{n}", reset: "never", manual: "free" },
    ],
  ] as const)("refuses %s", (key, known, changed) => {
    define({ key, ...known });

    expect(definitionError({ key, ...changed })).toBe(
      `numbering ${key}: two definitions use this key`,
    );
  });

  it("accepts the same definition again", () => {
    define({ key: "requests.repeated", ...first });

    expect(definitionError({ key: "requests.repeated", ...first })).toBe(
      "accepted",
    );
  });

  it("uses the new definition after a reload in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    define({ key: "requests.reloaded", ...first });

    const reloaded = define({
      key: "requests.reloaded",
      ...first,
      format: "R/{n}",
    });

    expect(renderNumber(reloaded, { value: 1, day: "2027-01-05" })).toBe("R/1");
  });
});
