import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { config, globalConfig } from "zod/v4/core";
import { en } from "zod/v4/locales";
import { resolveLegalConfig } from "../legal-config";

const initialLocaleError = globalConfig.localeError;

afterAll(() => {
  config({ localeError: initialLocaleError });
});

describe.each([
  ["no Zod locale loaded, as in the browser", undefined],
  ["the English Zod locale loaded by other code", en().localeError],
])("legal config messages with %s", (_label, localeError) => {
  beforeEach(() => {
    config({ localeError });
  });

  it.each([
    ["undefined", undefined, "undefined"],
    ["null", null, "null"],
    ["text", "analytics", "string"],
    ["a number", 5, "number"],
    ["NaN", Number.NaN, "NaN"],
    ["Infinity", Infinity, "Infinity"],
    ["minus Infinity", -Infinity, "-Infinity"],
    ["an array", [], "array"],
    ["a function", () => ({}), "function"],
  ])(
    "says that a config given as %s is not an object",
    (_name, input, type) => {
      expect(resolveLegalConfig(input).error?.message).toBe(
        `Invalid src/features/legal/legal.config.ts: (root): Invalid input: expected object, received ${type}`,
      );
    },
  );

  it("says that cookieCategories is missing", () => {
    expect(resolveLegalConfig({ consentVersion: 1 }).error?.message).toBe(
      "Invalid src/features/legal/legal.config.ts: cookieCategories: Invalid input: expected array, received undefined",
    );
  });

  it.each([
    ["text", "analytics", "string"],
    ["null", null, "null"],
    ["an object", { analytics: true }, "object"],
    ["a boolean", true, "boolean"],
    ["a number", 5, "number"],
    ["NaN", Number.NaN, "NaN"],
    ["Infinity", Infinity, "Infinity"],
    ["minus Infinity", -Infinity, "-Infinity"],
  ])(
    "says that cookieCategories given as %s is not an array",
    (_name, cookieCategories, type) => {
      expect(
        resolveLegalConfig({ cookieCategories, consentVersion: 1 }).error
          ?.message,
      ).toBe(
        `Invalid src/features/legal/legal.config.ts: cookieCategories: Invalid input: expected array, received ${type}`,
      );
    },
  );

  it("says that consentVersion is missing", () => {
    expect(resolveLegalConfig({ cookieCategories: [] }).error?.message).toBe(
      "Invalid src/features/legal/legal.config.ts: consentVersion: consentVersion must be a positive integer",
    );
  });

  it("names both required fields of an empty config", () => {
    expect(resolveLegalConfig({}).error?.message).toBe(
      "Invalid src/features/legal/legal.config.ts: cookieCategories: Invalid input: expected array, received undefined; consentVersion: consentVersion must be a positive integer",
    );
  });

  it.each([
    [
      "consentVersion 0",
      { consentVersion: 0 },
      "consentVersion: consentVersion must be a positive integer",
    ],
    [
      "consentVersion 0.5",
      { consentVersion: 0.5 },
      "consentVersion: consentVersion must be a positive integer",
    ],
    [
      "consentVersion as text",
      { consentVersion: "1" },
      "consentVersion: consentVersion must be a positive integer",
    ],
    [
      "consentVersion null",
      { consentVersion: null },
      "consentVersion: consentVersion must be a positive integer",
    ],
    [
      "consentVersion above the safe integers",
      { consentVersion: 9007199254740992 },
      "consentVersion: consentVersion must be a positive integer",
    ],
    [
      "termsVersion 0.5",
      { termsVersion: 0.5 },
      "termsVersion: termsVersion must be a positive integer",
    ],
    [
      "consentMaxAgeDays 396",
      { consentMaxAgeDays: 396 },
      "consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395",
    ],
    [
      "consentMaxAgeDays 0.5",
      { consentMaxAgeDays: 0.5 },
      "consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395",
    ],
    [
      "consentMaxAgeDays as text",
      { consentMaxAgeDays: "30" },
      "consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395",
    ],
    [
      "a consentCookieName that is a number",
      { consentCookieName: 5 },
      "consentCookieName: consentCookieName must be 1-64 letters, digits, _ or -",
    ],
    [
      "a consentCookieName with a space",
      { consentCookieName: "a b" },
      "consentCookieName: consentCookieName must be 1-64 letters, digits, _ or -",
    ],
    [
      "a reserved consentCookieName",
      { consentCookieName: "better-auth" },
      "consentCookieName: consentCookieName must not be NEXT_LOCALE, a better-auth cookie or use the __Host- or __Secure- prefix",
    ],
    [
      "a reserved consentCookieName with a space",
      { consentCookieName: "better-auth x" },
      "consentCookieName: consentCookieName must be 1-64 letters, digits, _ or -; consentCookieName: consentCookieName must not be NEXT_LOCALE, a better-auth cookie or use the __Host- or __Secure- prefix",
    ],
    [
      "signupTermsAcceptance as text",
      { signupTermsAcceptance: "yes" },
      "signupTermsAcceptance: signupTermsAcceptance must be true or false",
    ],
    [
      "a category that is a number",
      { cookieCategories: [5] },
      "cookieCategories.0: unknown cookie category: 5",
    ],
    [
      "the same unknown category twice",
      { cookieCategories: ["tracking", "tracking"] },
      "cookieCategories.0: unknown cookie category: tracking; cookieCategories.1: unknown cookie category: tracking",
    ],
    [
      "a category given three times",
      { cookieCategories: ["analytics", "analytics", "analytics"] },
      "cookieCategories.1: duplicate cookie category: analytics; cookieCategories.2: duplicate cookie category: analytics",
    ],
  ])("keeps the exact message for %s", (_name, extra, problem) => {
    expect(
      resolveLegalConfig({
        cookieCategories: [],
        consentVersion: 1,
        ...extra,
      }).error?.message,
    ).toBe(`Invalid src/features/legal/legal.config.ts: ${problem}`);
  });
});
