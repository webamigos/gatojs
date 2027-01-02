import { describe, expect, it } from "vitest";
import {
  createFormSchema,
  formIdSchema,
  updateFormSchema,
} from "../form.schemas";

const INPUT = {
  title: "Ask us",
  introduction: "We answer in a day",
  consentText: "I agree",
  locale: "en",
  nameField: "off",
  phoneField: "optional",
  companyField: "required",
};
const ID = "0190a000-0000-7000-8000-000000000001";
const VERSION = "2027-03-01T09:00:00.000Z";

describe("the settings of a new form", () => {
  it("are accepted as they are", () => {
    expect(createFormSchema.parse(INPUT)).toEqual(INPUT);
  });

  it("are trimmed, and empty texts are null", () => {
    expect(
      createFormSchema.parse({
        ...INPUT,
        title: " Ask us ",
        introduction: "  ",
        consentText: "",
      }),
    ).toEqual({ ...INPUT, introduction: null, consentText: null });
  });

  it.each([
    ["no title", { title: "" }],
    ["a title of spaces", { title: "  " }],
    ["a title of 121 characters", { title: "a".repeat(121) }],
    ["a text above of 2001 characters", { introduction: "a".repeat(2001) }],
    ["a consent of 2001 characters", { consentText: "a".repeat(2001) }],
    ["a null character in the title", { title: "a\u0000b" }],
    ["a language that the project does not have", { locale: "de" }],
    ["an unknown use of the name", { nameField: "hidden" }],
    ["an unknown use of the phone", { phoneField: "" }],
    ["no use of the company", { companyField: undefined }],
    ["an organization", { organizationId: ID }],
    ["a key", { key: "k7Rz-Qw_AAAAAAAAAAAAAA" }],
  ])("are refused with %s", (_label, fields) => {
    expect(createFormSchema.safeParse({ ...INPUT, ...fields }).success).toBe(
      false,
    );
  });

  it("are accepted at the longest", () => {
    expect(
      createFormSchema.safeParse({
        ...INPUT,
        title: "a".repeat(120),
        introduction: "a".repeat(2000),
        consentText: "a".repeat(2000),
      }).success,
    ).toBe(true);
  });
});

describe("a change of a form", () => {
  it("needs the id of the form and the version that was read", () => {
    const change = { ...INPUT, id: ID, version: VERSION };

    expect(updateFormSchema.parse(change)).toEqual(change);
    expect(updateFormSchema.safeParse({ ...INPUT, id: ID }).success).toBe(
      false,
    );
    expect(
      updateFormSchema.safeParse({ ...INPUT, version: VERSION }).success,
    ).toBe(false);
    expect(updateFormSchema.safeParse({ ...change, id: "1" }).success).toBe(
      false,
    );
  });

  it("names one form by its id and nothing else", () => {
    expect(formIdSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(formIdSchema.safeParse({ id: "1" }).success).toBe(false);
    expect(formIdSchema.safeParse({ id: ID, organizationId: ID }).success).toBe(
      false,
    );
  });
});
