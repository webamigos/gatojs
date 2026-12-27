import { describe, expect, it } from "vitest";
import { archiveEvent, archiveInputSchema } from "../archive.schemas";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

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
  ])("refuses %s", (_what, input) => {
    expect(archiveInputSchema.safeParse(input).success).toBe(false);
  });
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
