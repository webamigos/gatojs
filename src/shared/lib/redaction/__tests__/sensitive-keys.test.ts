import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  isSensitiveKey,
  normalizeKey,
  SENSITIVE_KEY_FRAGMENTS,
} from "@/shared/lib/redaction/sensitive-keys";

describe("SENSITIVE_KEY_FRAGMENTS", () => {
  it("lists the fragments from the spec", () => {
    expect([...SENSITIVE_KEY_FRAGMENTS]).toEqual([
      "password",
      "secret",
      "token",
      "apikey",
      "authorization",
      "cookie",
      "session",
      "privatekey",
      "hashedkey",
    ]);
  });
});

describe("normalizeKey", () => {
  it.each([
    ["API_KEY", "apikey"],
    ["api-key", "apikey"],
    ["Hashed_Key", "hashedkey"],
    ["a-b_c-d_e", "abcde"],
    ["sessionToken", "sessiontoken"],
    ["", ""],
  ])("%s becomes %s", (input, expected) => {
    expect(normalizeKey(input)).toBe(expected);
  });
});

describe("isSensitiveKey", () => {
  it.each([
    "apiKey",
    "API_KEY",
    "api-key",
    "hashedKey",
    "hashed_key",
    "privateKey",
    "PRIVATE-KEY",
    "sessionToken",
    "Authorization",
    "x_secret",
    "userPassword",
    "Set-Cookie",
    "cookie",
    "session",
    "xpasswordx",
    "xsecretx",
    "xtokenx",
    "xapikeyx",
    "xauthorizationx",
    "xcookiex",
    "xsessionx",
    "xprivatekeyx",
    "xhashedkeyx",
  ])("%s is sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each([
    "keyboard",
    "name",
    "key",
    "api",
    "pass",
    "tok",
    "hashed",
    "private",
    "organizationId",
    "invoiceId",
    "",
  ])("%s is not sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });

  test.prop([
    fc.constantFrom(
      "password",
      "secret",
      "token",
      "apikey",
      "authorization",
      "cookie",
      "session",
      "privatekey",
      "hashedkey",
    ),
    fc.stringMatching(/^[a-z0-9]{0,6}$/),
    fc.stringMatching(/^[a-z0-9]{0,6}$/),
    fc.array(fc.constantFrom("", "_", "-"), { minLength: 12, maxLength: 12 }),
    fc.array(fc.boolean(), { minLength: 12, maxLength: 12 }),
  ])(
    "a key holding a fragment with any case and any _ or - separators is sensitive",
    (fragment, prefix, suffix, separators, upper) => {
      const spelled = [...fragment]
        .map((char, index) => {
          const cased = upper[index] ? char.toUpperCase() : char;
          return `${cased}${index < fragment.length - 1 ? separators[index] : ""}`;
        })
        .join("");
      expect(isSensitiveKey(`${prefix}${spelled}${suffix}`)).toBe(true);
    },
  );

  test.prop([fc.stringMatching(/^[bfgjlqvxBFGJLQVX0-9_-]{0,24}$/)])(
    "a key without the letters of any fragment is not sensitive",
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});
