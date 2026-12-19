import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  applyMessageOverrides,
  messageOverrideProblems,
} from "@/i18n/message-overrides";
import en from "../en.json";
import pl from "../pl.json";

const messages = { en: { auth: en }, pl: { auth: pl } };

function translate(
  locale: "en" | "pl",
  key: string,
  values: Record<string, number>,
  source: Record<string, unknown> = messages[locale],
): string {
  const t = createTranslator({
    locale,
    messages: source as Record<string, Record<string, string>>,
    namespace: "auth",
  } as never) as unknown as (key: string, values: object) => string;
  return t(key, values);
}

describe("auth.error-password-too-short", () => {
  it.each([
    ["en", 12, "Password must be at least 12 characters"],
    ["en", 8, "Password must be at least 8 characters"],
    ["pl", 12, "Hasło musi mieć co najmniej 12 znaków"],
    ["pl", 22, "Hasło musi mieć co najmniej 22 znaki"],
    ["pl", 8, "Hasło musi mieć co najmniej 8 znaków"],
    ["pl", 32, "Hasło musi mieć co najmniej 32 znaki"],
    ["pl", 112, "Hasło musi mieć co najmniej 112 znaków"],
    ["pl", 128, "Hasło musi mieć co najmniej 128 znaków"],
  ] as const)("%s with min %i reads %s", (locale, min, expected) => {
    expect(translate(locale, "error-password-too-short", { min })).toBe(
      expected,
    );
  });
});

describe("auth.new-password-placeholder", () => {
  it.each([
    ["en", 12, "Min. 12 characters"],
    ["pl", 12, "Min. 12 znaków"],
    ["pl", 24, "Min. 24 znaki"],
  ] as const)("%s with min %i reads %s", (locale, min, expected) => {
    expect(translate(locale, "new-password-placeholder", { min })).toBe(
      expected,
    );
  });
});

describe("auth.error-new-password-too-short", () => {
  it.each([
    ["en", 12, "New password must be at least 12 characters"],
    ["pl", 12, "Nowe hasło musi mieć co najmniej 12 znaków"],
    ["pl", 22, "Nowe hasło musi mieć co najmniej 22 znaki"],
  ] as const)("%s with min %i reads %s", (locale, min, expected) => {
    expect(translate(locale, "error-new-password-too-short", { min })).toBe(
      expected,
    );
  });
});

describe("a project override of auth.error-password-too-short without {min}", () => {
  const overrides = { auth: { "error-password-too-short": "Too short" } };

  it("is accepted by the override validation", () => {
    expect(
      messageOverrideProblems({
        base: messages,
        overrides: { en: overrides },
        knownNamespaces: ["auth"],
        locales: ["en", "pl"],
      }),
    ).toEqual([]);
  });

  it("renders as written when the message is formatted with min", () => {
    const merged = applyMessageOverrides(messages.en, overrides);

    expect(
      translate("en", "error-password-too-short", { min: 12 }, merged),
    ).toBe("Too short");
  });
});
