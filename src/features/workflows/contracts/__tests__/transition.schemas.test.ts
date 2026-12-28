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
  reasonSchema,
  requiredReasonSchema,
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

  it("counts the reason without outer spaces, up to 1,000 characters", () => {
    expect(accepts({ reason: "x".repeat(1000) })).toBe(true);
    expect(accepts({ reason: ` ${"x".repeat(1000)} ` })).toBe(true);
    expect(accepts({ reason: "x".repeat(1001) })).toBe(false);
  });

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

function messagesOf(schema: z.ZodType, value: unknown): string[] {
  return (schema.safeParse(value).error?.issues ?? []).map(
    ({ message }) => message,
  );
}

describe("a required reason", () => {
  it("is kept without the spaces around it", () => {
    expect(requiredReasonSchema.parse("  Duplicate  ")).toBe("Duplicate");
  });

  it("can have 1,000 characters and spaces around them", () => {
    expect(messagesOf(requiredReasonSchema, ` ${"x".repeat(1000)} `)).toEqual(
      [],
    );
  });

  it("is only missing, and not also too long, with 1,001 invisible characters", () => {
    expect(messagesOf(requiredReasonSchema, "\u200b".repeat(1001))).toEqual([
      "workflows.reason-required",
    ]);
  });
});

describe("the message of a refused reason", () => {
  it("is the code of a reason that is too long", () => {
    const reason = "x".repeat(1001);

    expect(messagesOf(reasonSchema, reason)).toEqual([
      "workflows.reason-too-long",
    ]);
    expect(messagesOf(requiredReasonSchema, reason)).toEqual([
      "workflows.reason-too-long",
    ]);
    expect(messagesOf(transitionInputSchema, { ...input, reason })).toEqual([
      "workflows.reason-too-long",
    ]);
  });

  it.each(["", "   "])("is the code of a missing reason for %j", (reason) => {
    expect(messagesOf(requiredReasonSchema, reason)).toEqual([
      "workflows.reason-required",
    ]);
    expect(messagesOf(reasonSchema, reason)).toEqual([]);
  });

  it.each([
    "\u200b\u2060",
    "\u200b",
    " \u200b ",
    "\u200b\n\u2060",
    "\u00ad",
    "\u3164",
    "\u0007",
  ])("is the code of a missing reason for the invisible %j", (reason) => {
    expect(messagesOf(requiredReasonSchema, reason)).toEqual([
      "workflows.reason-required",
    ]);
    expect(messagesOf(reasonSchema, reason)).toEqual([]);
    expect(accepts({ reason })).toBe(true);
  });

  it.each([
    "Dupli\u200bcate",
    "\u200bDuplicate\u2060",
    "\u{1f469}\u200d\u{1f4bb}",
    "x",
    ".",
  ])("does not exist for %j, which is kept unchanged", (reason) => {
    expect(requiredReasonSchema.parse(reason)).toBe(reason);
    expect(reasonSchema.parse(reason)).toBe(reason);
  });

  test.prop([fc.stringMatching(/^[ \n\u200b\u2060]{0,40}$/)])(
    "is never missing for a mix of spaces and invisible characters",
    (reason) => {
      expect(messagesOf(requiredReasonSchema, reason)).toEqual([
        "workflows.reason-required",
      ]);
    },
  );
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
