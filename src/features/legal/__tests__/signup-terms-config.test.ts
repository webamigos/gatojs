import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  defineLegalConfig,
  LegalConfigError,
  resolveLegalConfig,
  type LegalConfig,
} from "../legal-config";

describe("signupTermsAcceptance in the legal config", () => {
  it("defaults to false when the project config does not mention it", () => {
    expect(
      resolveLegalConfig({ cookieCategories: [], consentVersion: 1 }).config
        .signupTermsAcceptance,
    ).toBe(false);
  });

  it("defaults to false through defineLegalConfig", () => {
    expect(
      defineLegalConfig({ cookieCategories: [], consentVersion: 1 })
        .signupTermsAcceptance,
    ).toBe(false);
  });

  it("keeps true when the project turns it on", () => {
    const result = resolveLegalConfig({
      cookieCategories: [],
      consentVersion: 3,
      signupTermsAcceptance: true,
    });

    expect(result.error).toBeNull();
    expect(result.config.signupTermsAcceptance).toBe(true);
    expect(result.config.consentVersion).toBe(3);
  });

  it("keeps an explicit false", () => {
    expect(
      resolveLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        signupTermsAcceptance: false,
      }).config.signupTermsAcceptance,
    ).toBe(false);
  });

  it.each(["yes", 1, null])(
    "rejects %j as not a boolean, naming the field, and still asks for the terms",
    (signupTermsAcceptance) => {
      const result = resolveLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        signupTermsAcceptance,
      });

      expect(result.error).toBeInstanceOf(LegalConfigError);
      expect(result.error?.message).toContain("signupTermsAcceptance");
      expect(result.config.signupTermsAcceptance).toBe(true);
    },
  );

  it("defineLegalConfig throws LegalConfigError for a non-boolean value", () => {
    expect(() =>
      defineLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        signupTermsAcceptance: "yes",
      } as unknown as LegalConfig),
    ).toThrow(LegalConfigError);
  });
});

describe("signupTermsAcceptance when another field is invalid", () => {
  const BAD = { cookieCategories: [], consentVersion: 1, consentMaxAgeDays: 0 };

  it("keeps asking for the terms and drops the termsVersion of the file", () => {
    const result = resolveLegalConfig({
      ...BAD,
      signupTermsAcceptance: true,
      termsVersion: 3,
    });

    expect(result.config).toEqual({
      cookieCategories: [],
      consentVersion: 1,
      termsVersion: 1,
      consentCookieName: "cookie_consent",
      consentMaxAgeDays: 180,
      signupTermsAcceptance: true,
    });
    expect(result.error).toBeInstanceOf(LegalConfigError);
    expect(result.error?.message).toBe(
      "Invalid src/features/legal/legal.config.ts: consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395",
    );
  });

  it.each([
    ["is absent", BAD],
    ["is false", { ...BAD, signupTermsAcceptance: false }],
    ["is undefined", { ...BAD, signupTermsAcceptance: undefined }],
  ])("does not ask for the terms when the field %s", (_name, input) => {
    const result = resolveLegalConfig(input);

    expect(result.error).toBeInstanceOf(LegalConfigError);
    expect(result.config.signupTermsAcceptance).toBe(false);
  });

  it.each([[null], ["text"], [[]]])(
    "does not ask for the terms when the whole config is %j",
    (input) => {
      const result = resolveLegalConfig(input);

      expect(result.error).toBeInstanceOf(LegalConfigError);
      expect(result.config.signupTermsAcceptance).toBe(false);
    },
  );

  test.prop([
    fc.anything().filter((value) => value !== undefined && value !== false),
  ])(
    "any value other than false and undefined counts as asking for the terms",
    (signupTermsAcceptance) => {
      expect(
        resolveLegalConfig({ ...BAD, signupTermsAcceptance }).config
          .signupTermsAcceptance,
      ).toBe(true);
    },
  );
});

describe("termsVersion in the legal config", () => {
  it("resolves to 1 when the project config does not mention it", () => {
    const result = resolveLegalConfig({
      cookieCategories: [],
      consentVersion: 2,
    });

    expect(result.error).toBeNull();
    expect(result.config.termsVersion).toBe(1);
  });

  it("resolves to 1 through defineLegalConfig", () => {
    expect(
      defineLegalConfig({ cookieCategories: [], consentVersion: 2 })
        .termsVersion,
    ).toBe(1);
  });

  it("keeps termsVersion 3 apart from consentVersion 1", () => {
    const result = resolveLegalConfig({
      cookieCategories: [],
      consentVersion: 1,
      termsVersion: 3,
    });

    expect(result.config.termsVersion).toBe(3);
    expect(result.config.consentVersion).toBe(1);
  });

  it.each([0, 1.5, "2"])(
    "rejects termsVersion %j with the exact file error and falls back to version 1",
    (termsVersion) => {
      const result = resolveLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        termsVersion,
      });

      expect(result.error).toBeInstanceOf(LegalConfigError);
      expect(result.error?.message).toBe(
        "Invalid src/features/legal/legal.config.ts: termsVersion: termsVersion must be a positive integer",
      );
      expect(result.config.termsVersion).toBe(1);
    },
  );

  it("defineLegalConfig throws for termsVersion 0", () => {
    expect(() =>
      defineLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        termsVersion: 0,
      }),
    ).toThrow("termsVersion: termsVersion must be a positive integer");
  });
});
