import { describe, expect, it } from "vitest";
import authEn from "../i18n/en.json";
import authPl from "../i18n/pl.json";

const EXPECTED: Record<string, { en: string; pl: string }> = {
  "continue-with": {
    en: "Continue with {provider}",
    pl: "Kontynuuj przez {provider}",
  },
  "error-account-not-linked": {
    en: "An account with this email already exists. Sign in with your password, then connect {provider} on your account page.",
    pl: "Konto z tym adresem e-mail już istnieje. Zaloguj się hasłem, a potem połącz {provider} na stronie konta.",
  },
  "error-social-sign-up-first": {
    en: "There is no account for this identity yet. Sign up first.",
    pl: "Nie ma jeszcze konta dla tej tożsamości. Najpierw się zarejestruj.",
  },
  "error-provider-no-email": {
    en: "{provider} did not share an email address. Allow access to your email address and try again.",
    pl: "Dostawca {provider} nie przekazał adresu e-mail. Zezwól na dostęp do adresu e-mail i spróbuj ponownie.",
  },
  "error-social-not-allowed": {
    en: "This account cannot sign in with {provider}. Sign in with your password.",
    pl: "To konto nie może logować się przez {provider}. Zaloguj się hasłem.",
  },
  "error-social-impersonating": {
    en: "Stop acting as another user before signing in with {provider}.",
    pl: "Zakończ działanie jako inny użytkownik, zanim zalogujesz się przez {provider}.",
  },
  "error-social-generic": {
    en: "Could not sign in with the external provider. Try again or use your password.",
    pl: "Nie udało się zalogować przez zewnętrznego dostawcę. Spróbuj ponownie albo użyj hasła.",
  },
  "error-account-not-linked-passwords-off": {
    en: "An account with this email already exists. Sign in with an email link, then connect {provider} on your account page.",
    pl: "Konto z tym adresem e-mail już istnieje. Zaloguj się linkiem z maila, a potem połącz {provider} na stronie konta.",
  },
  "error-social-not-allowed-passwords-off": {
    en: "This account cannot sign in with {provider}. Sign in with an email link.",
    pl: "To konto nie może logować się przez {provider}. Zaloguj się linkiem z maila.",
  },
  "error-social-generic-passwords-off": {
    en: "Could not sign in with the external provider. Try again or use an email link.",
    pl: "Nie udało się zalogować przez zewnętrznego dostawcę. Spróbuj ponownie albo użyj linku z maila.",
  },
  "error-social-sign-up-first-passwords-off": {
    en: "There is no account for this identity yet. Ask an administrator to add you.",
    pl: "Nie ma jeszcze konta dla tej tożsamości. Poproś administratora o dodanie konta.",
  },
  "error-email-not-verified": {
    en: "Confirm your email address first. You will find the link in your inbox.",
    pl: "Najpierw potwierdź adres e-mail. Link znajdziesz w swojej skrzynce.",
  },
};

describe("social sign-in messages", () => {
  it.each(Object.entries(EXPECTED))("has %s in English", (key, texts) => {
    expect((authEn as unknown as Record<string, unknown>)[key]).toBe(texts.en);
  });

  it.each(Object.entries(EXPECTED))("has %s in Polish", (key, texts) => {
    expect((authPl as unknown as Record<string, unknown>)[key]).toBe(texts.pl);
  });
});
