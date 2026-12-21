import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import authEn from "@/features/auth/i18n/en.json";
import { useAuthErrorMessage } from "../use-auth-error-message";

const MESSAGES = {
  pl: { ...corePl, auth: authPl },
  en: { ...coreEn, auth: authEn },
};

function resolverIn(locale: "pl" | "en") {
  const { result } = renderHook(() => useAuthErrorMessage(), {
    wrapper: ({ children }) => (
      <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
        {children}
      </TestIntlProvider>
    ),
  });
  return result.current;
}

describe("useAuthErrorMessage", () => {
  it.each([
    ["en", "SIGNUP_DISABLED", "Sign-up is disabled"],
    ["pl", "SIGNUP_DISABLED", "Rejestracja jest wyłączona"],
    [
      "en",
      "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
      "You cannot leave the organization as its only owner",
    ],
    [
      "pl",
      "ORGANIZATION_SLUG_ALREADY_TAKEN",
      "Organizacja o tej nazwie już istnieje",
    ],
    [
      "en",
      "BANNED_USER",
      "Your account is suspended. Contact an administrator.",
    ],
    ["pl", "PASSWORD_TOO_SHORT", "Hasło musi mieć co najmniej 8 znaków"],
    ["pl", "SESSION_EXPIRED", "Sesja wygasła. Zaloguj się ponownie."],
    [
      "en",
      "PASSWORD_SIGN_IN_DISABLED",
      "Password sign-in is turned off. Use a sign-in link.",
    ],
    [
      "pl",
      "PASSWORD_SIGN_IN_DISABLED",
      "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
    ],
  ] as const)("%s: code %s resolves to %s", (locale, code, text) => {
    expect(resolverIn(locale)({ code }, "fallback text")).toBe(text);
  });

  it("returns the fallback for an unknown code", () => {
    expect(resolverIn("en")({ code: "SOMETHING_NEW" }, "fallback text")).toBe(
      "fallback text",
    );
  });

  it("returns the fallback and not the server message for an error with only a message", () => {
    const error = { message: "Raw server text" };

    expect(resolverIn("en")(error as never, "fallback text")).toBe(
      "fallback text",
    );
  });

  it("returns the fallback and not the server message for an unknown code with a message", () => {
    const error = { code: "SOMETHING_NEW", message: "Raw server text" };

    expect(resolverIn("pl")(error, "tekst zastępczy")).toBe("tekst zastępczy");
  });

  it.each([null, undefined, {}])("returns the fallback for %j", (error) => {
    expect(resolverIn("en")(error, "fallback text")).toBe("fallback text");
  });

  it.each(["toString", "__proto__", "constructor", "hasOwnProperty"])(
    "returns the fallback for the inherited property name %s",
    (code) => {
      expect(resolverIn("en")({ code }, "fallback text")).toBe("fallback text");
    },
  );
});
