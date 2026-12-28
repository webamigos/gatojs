import { fc, test } from "@fast-check/vitest";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the contract must not load the database client");
});

vi.mock("@/generated/prisma/client", () => {
  throw new Error("the contract must not load the generated client");
});

vi.mock("next-intl/server", () => {
  throw new Error("the contract must not load a server-only library");
});

import {
  statusTransitionEvent,
  transitionInputSchema,
  type StatusTransition,
} from "../transition.schemas";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const input = { recordId: RECORD_ID, transition: "cancel", from: "submitted" };

const change = {
  workflow: "requests.sample",
  recordId: RECORD_ID,
  statusChangeId: "01a27925-0900-7000-8000-000000000002",
  transition: "cancel",
  from: "submitted",
  to: "cancelled",
};

function accepts(changes: Record<string, unknown>): boolean {
  return transitionInputSchema.safeParse({ ...input, ...changes }).success;
}

describe("transitionInputSchema", () => {
  it("accepts an input without a reason", () => {
    expect(transitionInputSchema.parse(input)).toEqual({
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: "cancel",
      from: "submitted",
    });
  });

  it("drops the fields of an imported change", () => {
    expect(
      transitionInputSchema.parse({
        ...input,
        source: "import",
        createdAt: "2020-01-02T00:00:00.000Z",
        at: "2020-01-02T00:00:00.000Z",
        author: "J. Smith",
        importedAuthor: "J. Smith",
      }),
    ).toEqual({
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: "cancel",
      from: "submitted",
    });
  });

  it("keeps the round of an approval, up to 64 characters", () => {
    expect(
      transitionInputSchema.parse({ ...input, round: "a1".repeat(32) }),
    ).toEqual({
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: "cancel",
      from: "submitted",
      round: "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1",
    });
    expect(accepts({ round: "a".repeat(65) })).toBe(false);
  });

  it.each([null, 7, ["a"], { not: "a" }])("refuses the round %j", (round) => {
    expect(accepts({ round })).toBe(false);
  });

  it("trims the reason", () => {
    expect(
      transitionInputSchema.parse({ ...input, reason: "  late  " }).reason,
    ).toBe("late");
  });

  it("writes the record id in lower case", () => {
    expect(
      transitionInputSchema.parse({
        ...input,
        recordId: "01A27925-0900-7000-8000-000000000001",
      }).recordId,
    ).toBe("01a27925-0900-7000-8000-000000000001");
  });

  it.each([1000, 1001, 5000])(
    "leaves a reason of %i characters to the engine, which has a message for its length",
    (length) => {
      expect(accepts({ reason: "x".repeat(length) })).toBe(true);
    },
  );

  it.each([
    ["a null character", "a\u0000b"],
    ["only a null character", "\u0000"],
    ["half of a character at the end", "x\ud800"],
    ["half of a character at the start", "\ude00x"],
    ["the halves of a character in the wrong order", "\ude00\ud83d"],
  ])("refuses a reason with %s, which cannot be stored", (_what, reason) => {
    expect(accepts({ reason })).toBe(false);
  });

  it.each([[7], [["a"]], [{ not: "a" }], [null]])(
    "refuses the reason %j",
    (reason) => {
      expect(accepts({ reason })).toBe(false);
    },
  );

  it.each(["Sold \u{1f600}", "Dupli\u200bcate", "\u200b\u2060", "\u0007"])(
    "keeps the reason %j as it is",
    (reason) => {
      expect(transitionInputSchema.parse({ ...input, reason }).reason).toBe(
        reason,
      );
    },
  );

  it("leaves a blank reason to the engine, which knows if one is required", () => {
    expect(accepts({ reason: "   " })).toBe(true);
  });

  it.each(["1", "", undefined, null, 1, `${RECORD_ID}0`])(
    "refuses the record id %j",
    (recordId) => {
      expect(accepts({ recordId })).toBe(false);
    },
  );

  it.each(["transition", "from"])("accepts 64 characters in %s", (name) => {
    expect(accepts({ [name]: "x".repeat(64) })).toBe(true);
    expect(accepts({ [name]: "x".repeat(65) })).toBe(false);
  });

  it.each(["transition", "from"])("needs a text in %s", (name) => {
    expect(accepts({ [name]: undefined })).toBe(false);
    expect(accepts({ [name]: null })).toBe(false);
    expect(accepts({ [name]: 7 })).toBe(false);
    expect(accepts({ [name]: ["submitted"] })).toBe(false);
  });

  it.each(["nope", "constructor", "toString"])(
    "leaves the unknown transition %s to the engine",
    (transition) => {
      expect(accepts({ transition })).toBe(true);
    },
  );

  test.prop([
    fc.uuid(),
    fc.boolean(),
    fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/),
    fc.option(
      fc
        .tuple(
          fc.stringMatching(/^[ \t\n\u00a0]{0,5}$/),
          fc.string({ unit: "grapheme", maxLength: 40 }),
          fc.stringMatching(/^[ \t\n\u00a0]{0,5}$/),
        )
        .map((parts) => parts.join("")),
      { nil: undefined },
    ),
  ])(
    "gives the same value when its result is parsed again",
    (id, upperCase, name, reason) => {
      const once = transitionInputSchema.parse({
        recordId: upperCase ? id.toUpperCase() : id,
        transition: name,
        from: name,
        reason,
      });

      expect(transitionInputSchema.parse(once)).toEqual(once);
    },
  );
});

describe("the values of a transition", () => {
  it("are kept as they were sent, for the schema of the transition", () => {
    expect(
      transitionInputSchema.parse({
        ...input,
        values: { paidOn: "2027-03-05", rows: [1, { a: null }], done: false },
      }).values,
    ).toEqual({ paidOn: "2027-03-05", rows: [1, { a: null }], done: false });
  });

  it("can be missing or empty", () => {
    expect(transitionInputSchema.parse(input)).not.toHaveProperty("values");
    expect(
      transitionInputSchema.parse({ ...input, values: {} }).values,
    ).toEqual({});
  });

  it.each([[null], [7], ["paidOn"], [[]], [["2027-03-05"]], [true]])(
    "cannot be %j",
    (values) => {
      expect(accepts({ values })).toBe(false);
    },
  );

  it("have names of at most 64 characters", () => {
    expect(accepts({ values: { ["x".repeat(64)]: 1 } })).toBe(true);
    expect(accepts({ values: { ["x".repeat(65)]: 1 } })).toBe(false);
  });

  it("leave their size to the engine, which has a message for it", () => {
    expect(accepts({ values: { note: "x".repeat(20_000) } })).toBe(true);
  });
});

describe("statusTransitionEvent", () => {
  it("has the change and no reason, which can hold personal data", () => {
    expect(Object.keys(statusTransitionEvent.shape).sort()).toEqual([
      "from",
      "recordId",
      "statusChangeId",
      "to",
      "transition",
      "workflow",
    ]);
  });

  it("drops values and a reason that somebody adds to the change", () => {
    expect(
      statusTransitionEvent.parse({
        ...change,
        reason: "Duplicate",
        values: { paidOn: "2027-03-05" },
        keptValues: { paidOn: "2027-03-05" },
      }),
    ).toEqual({
      workflow: "requests.sample",
      recordId: "01a27925-0900-7000-8000-000000000001",
      statusChangeId: "01a27925-0900-7000-8000-000000000002",
      transition: "cancel",
      from: "submitted",
      to: "cancelled",
    });
  });

  it("gives back a change as it is", () => {
    expect(statusTransitionEvent.parse(change)).toEqual({
      workflow: "requests.sample",
      recordId: "01a27925-0900-7000-8000-000000000001",
      statusChangeId: "01a27925-0900-7000-8000-000000000002",
      transition: "cancel",
      from: "submitted",
      to: "cancelled",
    });
  });

  it.each([
    "workflow",
    "recordId",
    "statusChangeId",
    "transition",
    "from",
    "to",
  ])("refuses a change without %s", (name) => {
    expect(
      statusTransitionEvent.safeParse({ ...change, [name]: undefined }).success,
    ).toBe(false);
  });

  it("can be described as JSON Schema, which a webhook event needs", () => {
    expect(z.toJSONSchema(statusTransitionEvent)).toMatchObject({
      type: "object",
      properties: {
        recordId: { type: "string" },
        statusChangeId: { type: "string" },
      },
    });
  });

  it("has the type StatusTransition", () => {
    expectTypeOf<StatusTransition>().toEqualTypeOf<{
      workflow: string;
      recordId: string;
      statusChangeId: string;
      transition: string;
      from: string;
      to: string;
    }>();
  });
});
