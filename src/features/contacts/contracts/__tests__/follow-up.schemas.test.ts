import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { closeFollowUpSchema } from "../close-follow-up.schemas";
import { addEntrySchema, updateEntrySchema } from "../entry.schemas";
import {
  addFollowUpReasonsSchema,
  addFollowUpSchema,
  deleteFollowUpReasonSchema,
  saveFollowUpReasonSchema,
  updateFollowUpSchema,
} from "../follow-up.schemas";

const COMPANY = "0190a000-0000-7000-8000-000000000001";
const PERSON = "0190a000-0000-7000-8000-0000000000e1";
const REASON = "0190a000-0000-7000-8000-0000000000d1";
const ID = "0190a000-0000-7000-8000-0000000000f1";
const VERSION = "2027-03-01T09:00:00.000Z";

const PLAN = { dueOn: "2027-03-10", reasonId: null, note: null };
const NEW = { ...PLAN, companyId: COMPANY, personId: null };
const SAVED = { ...PLAN, id: ID, version: VERSION, assigneeId: null };
const DONE = { id: ID, version: VERSION, outcome: "done" };
const CALL = { kind: "call", text: "Called" };
const NEXT = { dueOn: "2027-03-20", note: null };

const accepts = (
  schema: { safeParse: (input: unknown) => { success: boolean } },
  input: unknown,
) => schema.safeParse(input).success;

describe("a new follow-up", () => {
  it("has a company, a person or both", () => {
    for (const [companyId, personId, isAccepted] of [
      [COMPANY, null, true],
      [null, PERSON, true],
      [COMPANY, PERSON, true],
      [null, null, false],
    ] as const) {
      expect(accepts(addFollowUpSchema, { ...NEW, companyId, personId })).toBe(
        isAccepted,
      );
    }
  });

  it("keeps the difference between nobody and no answer about the assignee", () => {
    expect(addFollowUpSchema.parse(NEW)).toStrictEqual(NEW);
    expect(addFollowUpSchema.parse({ ...NEW, assigneeId: null })).toStrictEqual(
      { ...NEW, assigneeId: null },
    );
  });

  it.each([
    "2027-02-30",
    "2027-02-29",
    "2027-3-10",
    "2027-03-10T00:00:00.000Z",
    "10.03.2027",
    " 2027-03-10",
    "",
    null,
    undefined,
  ])("is not accepted for the day %j", (dueOn) => {
    expect(accepts(addFollowUpSchema, { ...NEW, dueOn })).toBe(false);
  });

  it("is accepted for the 29th of February of a leap year", () => {
    expect(accepts(addFollowUpSchema, { ...NEW, dueOn: "2028-02-29" })).toBe(
      true,
    );
  });

  it("has a note of at most 500 characters after trimming, and a blank one is none", () => {
    const noteOf = (note: string) =>
      addFollowUpSchema.parse({ ...NEW, note }).note;

    expect(noteOf(" a\n b \n")).toBe("a\n b");
    expect(noteOf("")).toBeNull();
    expect(noteOf(" \n ")).toBeNull();
    for (const [note, isAccepted] of [
      [` ${"x".repeat(500)} `, true],
      ["x".repeat(501), false],
      ["a\u0000b", false],
    ] as const) {
      expect(accepts(addFollowUpSchema, { ...NEW, note })).toBe(isAccepted);
    }
  });

  it("has nothing that the server writes itself", () => {
    for (const extra of [
      { id: ID },
      { organizationId: COMPANY },
      { createdById: PERSON },
      { closedAt: VERSION },
      { outcome: "done" },
      { state: "today" },
    ]) {
      expect(accepts(addFollowUpSchema, { ...NEW, ...extra })).toBe(false);
    }
  });
});

describe("a changed follow-up", () => {
  it("needs the id, the version and every field", () => {
    expect(accepts(updateFollowUpSchema, SAVED)).toBe(true);
    for (const key of [
      "id",
      "version",
      "dueOn",
      "reasonId",
      "note",
      "assigneeId",
    ]) {
      expect(
        accepts(updateFollowUpSchema, { ...SAVED, [key]: undefined }),
      ).toBe(false);
    }
  });

  it("does not move to another company or person", () => {
    expect(
      accepts(updateFollowUpSchema, { ...SAVED, companyId: COMPANY }),
    ).toBe(false);
    expect(accepts(updateFollowUpSchema, { ...SAVED, personId: null })).toBe(
      false,
    );
  });
});

describe("a closed follow-up", () => {
  it.each([
    [{}, true],
    [{ entry: CALL }, true],
    [{ next: NEXT }, true],
    [{ entry: CALL, next: NEXT }, true],
    [{ outcome: "cancelled" }, true],
    [{ outcome: "cancelled", entry: CALL }, false],
    [{ outcome: "cancelled", next: NEXT }, false],
    [{ outcome: "cancelled", entry: CALL, next: NEXT }, false],
    [{ outcome: "later" }, false],
    [{ outcome: undefined }, false],
    [{ version: undefined }, false],
    [{ entry: { ...CALL, text: " " } }, false],
    [{ entry: { ...CALL, text: "x".repeat(5001) } }, false],
    [{ entry: { ...CALL, companyId: COMPANY } }, false],
    [{ next: { ...NEXT, assigneeId: PERSON } }, false],
    [{ next: { ...NEXT, dueOn: "2027-02-30" } }, false],
    [{ next: { ...NEXT, note: "x".repeat(501) } }, false],
    [{ reasonId: REASON }, false],
  ])("with %j is accepted: %s", (fields, isAccepted) => {
    expect(accepts(closeFollowUpSchema, { ...DONE, ...fields })).toBe(
      isAccepted,
    );
  });
});

describe("an entry with a day to come back on", () => {
  const ENTRY = { ...CALL, companyId: COMPANY, personId: null };

  it("has the plan without a company or a person of its own", () => {
    expect(accepts(addEntrySchema, { ...ENTRY, followUp: PLAN })).toBe(true);
    for (const followUp of [
      null,
      {},
      { ...PLAN, companyId: COMPANY },
      { ...PLAN, personId: PERSON },
      { ...PLAN, dueOn: null },
    ]) {
      expect(accepts(addEntrySchema, { ...ENTRY, followUp })).toBe(false);
    }
  });

  it("is only a new one", () => {
    const saved = { ...ENTRY, id: ID, version: VERSION };

    expect(accepts(updateEntrySchema, saved)).toBe(true);
    expect(accepts(updateEntrySchema, { ...saved, followUp: PLAN })).toBe(
      false,
    );
  });
});

describe("the name of a reason", () => {
  it("has 1 to 60 characters after trimming", () => {
    expect(
      saveFollowUpReasonSchema.parse({ name: ` ${"x".repeat(60)} ` }),
    ).toStrictEqual({ name: "x".repeat(60) });
    for (const name of ["", "  ", "x".repeat(61), "a\u0000b", null]) {
      expect(accepts(saveFollowUpReasonSchema, { name })).toBe(false);
      expect(accepts(addFollowUpReasonsSchema, { names: ["A", name] })).toBe(
        false,
      );
    }
  });

  it("is one of 1 to 10 added at once", () => {
    const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

    expect(accepts(addFollowUpReasonsSchema, { names: ["a"] })).toBe(true);
    expect(accepts(addFollowUpReasonsSchema, { names: ten })).toBe(true);
    expect(accepts(addFollowUpReasonsSchema, { names: [...ten, "k"] })).toBe(
      false,
    );
    expect(accepts(addFollowUpReasonsSchema, { names: [] })).toBe(false);
  });

  it("is removed by the id alone", () => {
    expect(accepts(deleteFollowUpReasonSchema, { id: REASON })).toBe(true);
    expect(accepts(deleteFollowUpReasonSchema, { id: "no-answer" })).toBe(
      false,
    );
    expect(
      accepts(deleteFollowUpReasonSchema, { id: REASON, force: true }),
    ).toBe(false);
  });
});

test.prop([fc.string({ maxLength: 600 })])(
  "a note is the same after a second parse",
  (note) => {
    const first = addFollowUpSchema.safeParse({ ...NEW, note });
    fc.pre(first.success);

    expect(addFollowUpSchema.parse(first.data)).toStrictEqual(first.data);
  },
);
