import { describe, expect, it } from "vitest";
import {
  answerQuoteSchema,
  recordAnswerSchema,
} from "../contracts/answer.schemas";

const ACCEPTED = {
  token: "a-token",
  locale: "en",
  answer: "accepted",
  firstName: "Ewa",
  lastName: "Adamska",
  email: "ewa@northwind.example",
  consent: true,
};
const REJECTED = {
  token: "a-token",
  locale: "pl",
  answer: "rejected",
  comment: "Too expensive",
};
const RECORDED = {
  versionId: "0190a000-0000-7000-8000-000000000101",
  answer: "accepted",
  day: "2027-03-01",
  firstName: "Ewa",
  lastName: "Adamska",
  comment: null,
};
const NULL_CHARACTER = "Ewa\u0000";

describe("the answer that a customer sends", () => {
  it("is taken with the spaces around the texts removed", () => {
    expect(
      answerQuoteSchema.parse({
        ...ACCEPTED,
        firstName: "  Ewa ",
        lastName: " Adamska\n",
        email: " ewa@northwind.example ",
      }),
    ).toEqual(ACCEPTED);
    expect(
      answerQuoteSchema.parse({ ...REJECTED, comment: " Too expensive " }),
    ).toEqual(REJECTED);
  });

  it.each(["", "   ", null])("has no comment for %j", (comment) => {
    expect(answerQuoteSchema.parse({ ...REJECTED, comment })).toEqual({
      ...REJECTED,
      comment: null,
    });
  });

  it("has the longest texts", () => {
    const longest = {
      ...ACCEPTED,
      firstName: "a".repeat(100),
      lastName: "b".repeat(100),
    };
    expect(answerQuoteSchema.parse(longest)).toEqual(longest);
    const comment = "c".repeat(2000);
    expect(answerQuoteSchema.parse({ ...REJECTED, comment })).toEqual({
      ...REJECTED,
      comment,
    });
  });

  it.each([
    { consent: false },
    { consent: "true" },
    { consent: undefined },
    { firstName: "" },
    { firstName: "   " },
    { firstName: null },
    { firstName: "a".repeat(101) },
    { firstName: NULL_CHARACTER },
    { lastName: "" },
    { lastName: undefined },
    { lastName: "b".repeat(101) },
    { email: "" },
    { email: "ewa" },
    { email: "ewa@northwind" },
    { email: "ewa@northwind.example, other@northwind.example" },
    { email: `${"a".repeat(250)}@b.example` },
    { token: 1 },
    { token: undefined },
    { locale: "de" },
    { answer: "maybe" },
    { answer: undefined },
    { comment: "Thanks" },
    { organizationId: "0190a000-0000-7000-8000-00000000000a" },
    { versionId: "0190a000-0000-7000-8000-000000000101" },
    { answeredAt: "2027-01-01T00:00:00.000Z" },
  ])("is not an acceptance with %j", (fields) => {
    expect(
      answerQuoteSchema.safeParse({ ...ACCEPTED, ...fields }).success,
    ).toBe(false);
  });

  it.each([
    { comment: "c".repeat(2001) },
    { comment: NULL_CHARACTER },
    { comment: undefined },
    { firstName: "Ewa" },
    { email: "ewa@northwind.example" },
    { consent: true },
    { locale: "de" },
  ])("is not a rejection with %j", (fields) => {
    expect(
      answerQuoteSchema.safeParse({ ...REJECTED, ...fields }).success,
    ).toBe(false);
  });
});

describe("the answer that a salesperson writes down", () => {
  it("needs both names for an acceptance and none for a rejection", () => {
    expect(recordAnswerSchema.parse(RECORDED)).toEqual(RECORDED);
    const nameless = {
      ...RECORDED,
      answer: "rejected",
      firstName: null,
      lastName: null,
    };
    expect(
      recordAnswerSchema.parse({ ...nameless, firstName: " ", comment: "" }),
    ).toEqual(nameless);
    const named = { ...RECORDED, answer: "rejected", comment: "By phone" };
    expect(recordAnswerSchema.parse(named)).toEqual(named);
  });

  it.each(["firstName", "lastName"])(
    "says that an acceptance has no %s",
    (field) => {
      for (const empty of [null, "", "  "]) {
        const { error } = recordAnswerSchema.safeParse({
          ...RECORDED,
          [field]: empty,
        });
        expect(error?.issues.map(({ path }) => path)).toEqual([[field]]);
      }
    },
  );

  it.each([
    { versionId: "1" },
    { answer: "maybe" },
    { day: "" },
    { day: null },
    { day: "2027-02-30" },
    { day: "01.03.2027" },
    { day: "2027-03-01T10:00:00.000Z" },
    { firstName: "a".repeat(101) },
    { lastName: "b".repeat(101) },
    { comment: "c".repeat(2001) },
    { comment: NULL_CHARACTER },
    { email: "ewa@northwind.example" },
    { consentText: "I accept" },
    { recordedById: "0190a000-0000-7000-8000-0000000000c1" },
  ])("is refused with %j", (fields) => {
    expect(
      recordAnswerSchema.safeParse({ ...RECORDED, ...fields }).success,
    ).toBe(false);
  });
});
