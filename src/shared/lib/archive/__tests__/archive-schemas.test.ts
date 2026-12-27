import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { archiveEvent, archiveInputSchema } from "../archive.schemas";
import { checkArchiveReason } from "../archive-reason";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const LONE_SURROGATE = /\p{Surrogate}/u;

const anyCharacter = fc.oneof(
  { weight: 8, arbitrary: fc.string({ unit: "grapheme", maxLength: 1 }) },
  { weight: 1, arbitrary: fc.constantFrom(" ", "\n", "\t") },
  {
    weight: 1,
    arbitrary: fc.constantFrom("\ud83d", "\ude00", "\ud800", "\u0000"),
  },
);

const anyText = fc.oneof(
  fc.string({ unit: anyCharacter, maxLength: 12 }),
  fc
    .tuple(
      fc.constantFrom("", " ", "\n", "\ud800"),
      fc.integer({ min: 990, max: 1_010 }),
      fc.constantFrom("", " ", "\n", "\ude00"),
    )
    .map(([before, length, after]) => before + "x".repeat(length) + after),
);

const wellFormedText = fc
  .string({ unit: "binary", maxLength: 50 })
  .filter((text) => !text.includes("\u0000"));

describe("archiveInputSchema", () => {
  it("accepts a record with and without a reason", () => {
    expect(archiveInputSchema.parse({ recordId: RECORD_ID })).toEqual({
      recordId: RECORD_ID,
    });
    expect(
      archiveInputSchema.parse({ recordId: RECORD_ID, reason: "Duplicate" }),
    ).toEqual({ recordId: RECORD_ID, reason: "Duplicate" });
  });

  it("leaves the length of the reason to the archive, which has a message for it", () => {
    expect(
      archiveInputSchema.safeParse({
        recordId: RECORD_ID,
        reason: "x".repeat(1_001),
      }).success,
    ).toBe(true);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["no record", {}],
    ["an empty id", { recordId: "" }],
    ["an id that is not a uuid", { recordId: "REQ/1/01/2027" }],
    ["an id that is a number", { recordId: 7 }],
    ["a condition instead of an id", { recordId: { not: null } }],
    ["a reason that is a number", { recordId: RECORD_ID, reason: 7 }],
    ["a reason that is a list", { recordId: RECORD_ID, reason: ["a"] }],
    [
      "a reason with a null character",
      { recordId: RECORD_ID, reason: "a\u0000b" },
    ],
    [
      "a reason that is a null character",
      { recordId: RECORD_ID, reason: "\u0000" },
    ],
    [
      "a reason that ends with half of a character",
      { recordId: RECORD_ID, reason: "x\ud800" },
    ],
    [
      "a reason that starts with half of a character",
      { recordId: RECORD_ID, reason: "\ude00x" },
    ],
    [
      "a reason with the halves of a character in the wrong order",
      { recordId: RECORD_ID, reason: "\ude00\ud83d" },
    ],
    [
      "a reason with half of a character next to a whole one",
      { recordId: RECORD_ID, reason: "\ud83d\ud83d\ude00" },
    ],
  ])("refuses %s", (_what, input) => {
    expect(archiveInputSchema.safeParse(input).success).toBe(false);
  });

  it("accepts a reason with an emoji, which is a pair of surrogates", () => {
    expect(
      archiveInputSchema.parse({
        recordId: RECORD_ID,
        reason: "Sold \ud83d\ude00",
      }),
    ).toEqual({ recordId: RECORD_ID, reason: "Sold \u{1f600}" });
  });

  test.prop([wellFormedText])(
    "accepts every well-formed reason without a null character as it is",
    (reason) => {
      expect(archiveInputSchema.parse({ recordId: RECORD_ID, reason })).toEqual(
        { recordId: RECORD_ID, reason },
      );
    },
  );

  test.prop(
    [fc.constantFrom("required" as const, "optional" as const), anyText],
    {
      numRuns: 1_000,
    },
  )(
    "lets through only a reason that is trimmed, 1 to 1,000 characters long and well formed",
    (rule, text) => {
      const input = archiveInputSchema.safeParse({
        recordId: RECORD_ID,
        reason: text,
      });
      if (!input.success) {
        return;
      }
      const checked = checkArchiveReason(rule, input.data.reason);
      if (!("reason" in checked) || checked.reason === null) {
        return;
      }

      expect(checked.reason).toMatch(/^\S(?:[^]{0,998}\S)?$/);
      expect(checked.reason).not.toMatch(LONE_SURROGATE);
      expect(checked.reason).not.toContain("\u0000");
    },
  );
});

describe("archiveEvent", () => {
  it("carries the record and drops a reason, because events go to webhooks", () => {
    expect(
      archiveEvent.parse({
        recordId: RECORD_ID,
        reason: "Duplicate",
        archivedAt: "2027-01-05T10:00:00.000Z",
      }),
    ).toEqual({ recordId: RECORD_ID });
  });

  it("needs the record", () => {
    expect(archiveEvent.safeParse({}).success).toBe(false);
  });
});
