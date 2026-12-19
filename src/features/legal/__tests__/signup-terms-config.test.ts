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
    "rejects %j as not a boolean, naming the field",
    (signupTermsAcceptance) => {
      const result = resolveLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        signupTermsAcceptance,
      });

      expect(result.error).toBeInstanceOf(LegalConfigError);
      expect(result.error?.message).toContain("signupTermsAcceptance");
      expect(result.config.signupTermsAcceptance).toBe(false);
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
