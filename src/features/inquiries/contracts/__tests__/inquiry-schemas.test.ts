import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { submitInquirySchema } from "../inquiry.schemas";

const INPUT = {
  version: "2027-03-01T09:00:00.000Z",
  openedAt: 1_804_000_000_000,
  trap: "",
  email: "anna@example.com",
  name: "Anna Nowak",
  phone: "600 700 800",
  company: "Northwind",
  message: "How much is the cable?",
  hasConsent: true,
};

function isAccepted(fields: object): boolean {
  return submitInquirySchema.safeParse({ ...INPUT, ...fields }).success;
}

describe("an inquiry typed in a form", () => {
  it("is accepted as it is", () => {
    expect(submitInquirySchema.parse(INPUT)).toEqual(INPUT);
  });

  it("is trimmed, and the email gets small letters", () => {
    expect(
      submitInquirySchema.parse({
        ...INPUT,
        email: "  Anna@Example.COM ",
        name: " Anna Nowak ",
        message: "\n How much?\n Thank you \n",
      }),
    ).toEqual({
      ...INPUT,
      email: "anna@example.com",
      name: "Anna Nowak",
      message: "How much?\n Thank you",
    });
  });

  it("has null in place of an optional field that is empty", () => {
    expect(
      submitInquirySchema.parse({
        ...INPUT,
        name: "",
        phone: "  ",
        company: null,
      }),
    ).toEqual({ ...INPUT, name: null, phone: null, company: null });
  });

  it.each([
    ["no email", { email: "" }],
    ["an email of spaces", { email: "  " }],
    ["an email without a domain", { email: "abc" }],
    ["two emails", { email: "anna@example.com,ewa@example.com" }],
    ["an email with a line break", { email: "anna@example.com\nBcc: x@y.pl" }],
    ["an email that is null", { email: null }],
    ["an empty message", { message: "" }],
    ["a message of spaces", { message: " \n " }],
    ["a message of 5001 characters", { message: "a".repeat(5001) }],
    ["a name of 201 characters", { name: "a".repeat(201) }],
    ["a phone of 51 characters", { phone: "1".repeat(51) }],
    ["a company of 201 characters", { company: "a".repeat(201) }],
    ["a null character in the message", { message: "a\u0000b" }],
    ["a null character in the name", { name: "a\u0000b" }],
    ["a tick that is a text", { hasConsent: "true" }],
    ["no tick", { hasConsent: undefined }],
    ["no hidden field", { trap: undefined }],
    ["a moment of opening that is a text", { openedAt: "1804000000000" }],
    ["a moment of opening that is not a number", { openedAt: Number.NaN }],
    ["a version that is not a moment", { version: "1" }],
    ["a field that no form has", { organizationId: "another" }],
  ])("is refused with %s", (_label, fields) => {
    expect(isAccepted(fields)).toBe(false);
  });

  it.each([
    ["a message of 5000 characters", { message: "a".repeat(5000) }],
    [
      "a message of 5000 characters and spaces around",
      { message: ` ${"a".repeat(5000)} ` },
    ],
    ["a name of 200 characters", { name: "a".repeat(200) }],
    ["a phone of 50 characters", { phone: "1".repeat(50) }],
    ["a company of 200 characters", { company: "a".repeat(200) }],
  ])("is accepted with %s", (_label, fields) => {
    expect(isAccepted(fields)).toBe(true);
  });

  test.prop([fc.emailAddress()])(
    "does not change after a second reading",
    (email) => {
      fc.pre(isAccepted({ email }));
      const once = submitInquirySchema.parse({ ...INPUT, email });

      expect(submitInquirySchema.parse(once)).toEqual(once);
    },
  );
});
