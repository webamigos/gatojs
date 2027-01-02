import { describe, expect, it } from "vitest";
import { fieldUse, wrongAnswers, type AskedFields } from "../inquiry.schemas";

const ALL_OPTIONAL: AskedFields = {
  nameField: "optional",
  phoneField: "optional",
  companyField: "optional",
  consentText: null,
};
const TYPED = {
  name: "Anna Nowak",
  phone: "600 700 800",
  company: "Northwind",
  hasConsent: false,
};
const EMPTY = { name: null, phone: null, company: null, hasConsent: false };

describe("how a form uses a field", () => {
  it("is read from the setting of that field", () => {
    const form: AskedFields = {
      nameField: "required",
      phoneField: "off",
      companyField: "optional",
      consentText: null,
    };

    expect(fieldUse(form, "name")).toBe("required");
    expect(fieldUse(form, "phone")).toBe("off");
    expect(fieldUse(form, "company")).toBe("optional");
  });
});

describe("the answers to a form", () => {
  it("are right with optional fields, typed or empty", () => {
    expect(wrongAnswers(ALL_OPTIONAL, TYPED)).toEqual([]);
    expect(wrongAnswers(ALL_OPTIONAL, EMPTY)).toEqual([]);
  });

  it.each([
    ["name", { nameField: "required" }],
    ["phone", { phoneField: "required" }],
    ["company", { companyField: "required" }],
  ] as const)(
    "are wrong without a required %s, and right with it",
    (field, setting) => {
      const form = { ...ALL_OPTIONAL, ...setting };

      expect(wrongAnswers(form, { ...TYPED, [field]: null })).toEqual([field]);
      expect(wrongAnswers(form, TYPED)).toEqual([]);
    },
  );

  it.each([
    ["name", { nameField: "off" }],
    ["phone", { phoneField: "off" }],
    ["company", { companyField: "off" }],
  ] as const)(
    "are wrong with a %s that the form does not ask about",
    (field, setting) => {
      const form = { ...ALL_OPTIONAL, ...setting };

      expect(wrongAnswers(form, TYPED)).toEqual([field]);
      expect(wrongAnswers(form, { ...TYPED, [field]: null })).toEqual([]);
    },
  );

  it("need a tick only when the form has a text of consent", () => {
    const withConsent = { ...ALL_OPTIONAL, consentText: "I agree" };

    expect(wrongAnswers(withConsent, TYPED)).toEqual(["hasConsent"]);
    expect(wrongAnswers(withConsent, { ...TYPED, hasConsent: true })).toEqual(
      [],
    );
    expect(wrongAnswers(ALL_OPTIONAL, { ...TYPED, hasConsent: true })).toEqual(
      [],
    );
  });

  it("name every wrong field at once", () => {
    const wrong = wrongAnswers(
      {
        nameField: "required",
        phoneField: "off",
        companyField: "required",
        consentText: "I agree",
      },
      { ...EMPTY, phone: "600" },
    );

    expect(wrong.toSorted()).toEqual([
      "company",
      "hasConsent",
      "name",
      "phone",
    ]);
  });
});
