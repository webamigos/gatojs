import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  addEntrySchema,
  deleteEntrySchema,
  listEntriesSchema,
  updateEntrySchema,
  writeCursor,
} from "../entry.schemas";

const COMPANY = "0190a000-0000-7000-8000-000000000001";
const PERSON = "0190a000-0000-7000-8000-0000000000e1";
const ENTRY = "0190a000-0000-7000-8000-0000000000f1";
const VERSION = "2027-03-01T09:00:00.000Z";

const FIELDS = {
  kind: "note",
  text: "Asked",
  companyId: COMPANY,
  personId: null,
};

describe("the fields of an entry", () => {
  it("are trimmed and keep the line breaks inside", () => {
    expect(
      addEntrySchema.parse({ ...FIELDS, text: " a\n\n b \n" }),
    ).toStrictEqual({ ...FIELDS, text: "a\n\n b" });
  });

  it("have a text of 1 to 5000 characters after trimming", () => {
    const accepts = (text: string) =>
      addEntrySchema.safeParse({ ...FIELDS, text }).success;

    expect(accepts("x")).toBe(true);
    expect(accepts(` ${"x".repeat(5000)} `)).toBe(true);
    expect(accepts("x".repeat(5001))).toBe(false);
    expect(accepts(" \n ")).toBe(false);
    expect(accepts("a\u0000b")).toBe(false);
  });

  it("need a company or a person, also in a change", () => {
    for (const [companyId, personId, isAccepted] of [
      [COMPANY, null, true],
      [null, PERSON, true],
      [COMPANY, PERSON, true],
      [null, null, false],
    ] as const) {
      const fields = { ...FIELDS, companyId, personId };
      expect(addEntrySchema.safeParse(fields).success).toBe(isAccepted);
      expect(
        updateEntrySchema.safeParse({ ...fields, id: ENTRY, version: VERSION })
          .success,
      ).toBe(isAccepted);
    }
  });

  it("have nothing that the server writes itself", () => {
    for (const extra of [
      { authorId: PERSON },
      { authorName: "Olga" },
      { source: "mailbox" },
      { organizationId: COMPANY },
      { id: ENTRY },
    ]) {
      expect(addEntrySchema.safeParse({ ...FIELDS, ...extra }).success).toBe(
        false,
      );
    }
  });

  it("need the version for a change and a removal", () => {
    expect(updateEntrySchema.safeParse({ ...FIELDS, id: ENTRY }).success).toBe(
      false,
    );
    expect(deleteEntrySchema.safeParse({ id: ENTRY }).success).toBe(false);
    expect(
      deleteEntrySchema.safeParse({ id: ENTRY, version: VERSION }).success,
    ).toBe(true);
  });
});

describe("the cursor of a history", () => {
  it("has the moment and the id", () => {
    expect(
      writeCursor({
        occurredAt: new Date("2027-02-28T03:00:00.250Z"),
        id: ENTRY,
      }),
    ).toBe("2027-02-28T03:00:00.250Z_0190a000-0000-7000-8000-0000000000f1");
  });

  test.prop([
    fc.date({
      min: new Date("1970-01-01T00:00:00.000Z"),
      max: new Date("2100-01-01T00:00:00.000Z"),
      noInvalidDate: true,
    }),
    fc.uuid({ version: 7 }),
  ])("is read back as it was written", (occurredAt, id) => {
    const cursor = writeCursor({ occurredAt, id });

    expect(listEntriesSchema.parse({ companyId: COMPANY, cursor })).toEqual({
      companyId: COMPANY,
      cursor: { occurredAt, id },
    });
  });

  test.prop([fc.string()])("of any text never throws", (cursor) => {
    expect(() =>
      listEntriesSchema.safeParse({ personId: PERSON, cursor }),
    ).not.toThrow();
  });
});
