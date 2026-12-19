import { afterEach, describe, expect, it, vi } from "vitest";
import legalEn from "../i18n/en.json";
import legalPl from "../i18n/pl.json";

async function fieldsFor(legalConfig: unknown) {
  vi.resetModules();
  vi.doMock("../legal.config", () => ({ legalConfig }));
  const { signupFields } = await import("../signup");
  const { signupFieldDefinitionProblems } =
    await import("@/shared/lib/modules/signup-fields");
  return { signupFields, signupFieldDefinitionProblems };
}

afterEach(() => {
  vi.doUnmock("../legal.config");
  vi.resetModules();
});

describe("legal sign-up fields", () => {
  it("declares no field with the config the seed ships with", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 1,
    });

    expect(signupFields).toEqual([]);
  });

  it("declares no field when signupTermsAcceptance is false", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 3,
      signupTermsAcceptance: false,
    });

    expect(signupFields).toEqual([]);
  });

  it("declares a required terms consent at /terms with the configured terms version", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 1,
      termsVersion: 3,
      signupTermsAcceptance: true,
    });

    expect(signupFields).toEqual([
      {
        id: "legal.terms",
        kind: "consent",
        label: "legal.signup-terms-label",
        required: true,
        consent: { href: "/terms", version: 3 },
        requiredMessage: "legal.signup-terms-required",
      },
    ]);
  });

  it("follows another termsVersion", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 1,
      termsVersion: 11,
      signupTermsAcceptance: true,
    });

    expect(signupFields[0]?.consent).toEqual({ href: "/terms", version: 11 });
  });

  it("does not take the cookie consentVersion into the sign-up terms", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 2,
      termsVersion: 1,
      signupTermsAcceptance: true,
    });

    expect(signupFields[0]?.consent).toEqual({ href: "/terms", version: 1 });
  });

  it("uses terms version 1 when termsVersion is not set, whatever the consentVersion", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 5,
      signupTermsAcceptance: true,
    });

    expect(signupFields[0]?.consent).toEqual({ href: "/terms", version: 1 });
  });

  it("is never pre-checked", async () => {
    const { signupFields } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 3,
      signupTermsAcceptance: true,
    });

    expect(signupFields[0]?.defaultValue).toBeUndefined();
  });

  it("passes the field definition checks of the module registry", async () => {
    const { signupFields, signupFieldDefinitionProblems } = await fieldsFor({
      cookieCategories: [],
      consentVersion: 3,
      signupTermsAcceptance: true,
    });

    expect(
      signupFieldDefinitionProblems([{ module: "legal", value: signupFields }]),
    ).toEqual([]);
  });
});

describe("legal sign-up messages", () => {
  it("has the English label and required message", () => {
    expect(legalEn["signup-terms-label"]).toBe(
      "I accept the <terms>terms of service</terms>",
    );
    expect(legalEn["signup-terms-required"]).toBe(
      "Accept the terms of service to sign up",
    );
  });

  it("has the Polish label and required message", () => {
    expect(legalPl["signup-terms-label"]).toBe(
      "Akceptuję <terms>regulamin</terms>",
    );
    expect(legalPl["signup-terms-required"]).toBe(
      "Zaakceptuj regulamin, aby się zarejestrować",
    );
  });
});
