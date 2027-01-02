import { describe, expect, it } from "vitest";
import { assignInquirySchema, saveNoteSchema } from "../inquiry.schemas";

const ID = "0190a000-0000-7000-8000-000000000001";
const OLGA = "0190a000-0000-7000-8000-0000000000a1";

describe("a choice of the person in charge", () => {
  it.each([OLGA, null])("is accepted for %s", (ownerId) => {
    expect(assignInquirySchema.parse({ id: ID, ownerId })).toEqual({
      id: ID,
      ownerId,
    });
  });

  it.each([
    ["no person", { ownerId: undefined }],
    ["an empty person", { ownerId: "" }],
    ["a person without a right id", { ownerId: "olga" }],
    ["an inquiry without a right id", { id: "1" }],
    ["an organization", { organizationId: ID }],
  ])("is refused with %s", (_label, fields) => {
    expect(
      assignInquirySchema.safeParse({ id: ID, ownerId: OLGA, ...fields })
        .success,
    ).toBe(false);
  });
});

describe("a note", () => {
  const INPUT = { id: ID, note: "Call on Monday", noteBefore: "Call" };

  it("is trimmed, and an empty one is null", () => {
    expect(saveNoteSchema.parse(INPUT)).toEqual(INPUT);
    expect(
      saveNoteSchema.parse({
        ...INPUT,
        note: " Call\n on Monday \n",
        noteBefore: "",
      }),
    ).toEqual({ id: ID, note: "Call\n on Monday", noteBefore: null });
    expect(saveNoteSchema.parse({ ...INPUT, note: " \n " }).note).toBeNull();
    expect(saveNoteSchema.parse({ ...INPUT, note: null }).note).toBeNull();
  });

  it("has at most 5000 characters", () => {
    const longest = { note: "a".repeat(5000), noteBefore: "b".repeat(5000) };

    expect(saveNoteSchema.parse({ id: ID, ...longest })).toEqual({
      id: ID,
      ...longest,
    });
    expect(
      saveNoteSchema.safeParse({ ...INPUT, note: "a".repeat(5001) }).success,
    ).toBe(false);
  });

  it.each([
    ["no note", { note: undefined }],
    ["no note from before", { noteBefore: undefined }],
    ["a note that is a number", { note: 1 }],
    ["a null character", { note: "a\u0000b" }],
    ["an inquiry without a right id", { id: "1" }],
    ["an organization", { organizationId: ID }],
  ])("is refused with %s", (_label, fields) => {
    expect(saveNoteSchema.safeParse({ ...INPUT, ...fields }).success).toBe(
      false,
    );
  });
});
