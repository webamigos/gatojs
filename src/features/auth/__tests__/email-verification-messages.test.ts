import { describe, expect, it } from "vitest";
import authEn from "../i18n/en.json";
import authPl from "../i18n/pl.json";

const EXPECTED: Record<string, { en: string; pl: string }> = {
  "verify-email-sent": {
    en: "We sent a confirmation link to {email}. Open it to finish signing up.",
    pl: "Wysłaliśmy link potwierdzający na adres {email}. Otwórz go, aby dokończyć rejestrację.",
  },
  "verify-email-resend": {
    en: "Send the link again",
    pl: "Wyślij link ponownie",
  },
  "verify-email-resent": {
    en: "If the account needs confirmation, we sent a new link.",
    pl: "Jeśli konto wymaga potwierdzenia, wysłaliśmy nowy link.",
  },
  "error-email-not-verified": {
    en: "Confirm your email address first. You will find the link in your inbox.",
    pl: "Najpierw potwierdź adres e-mail. Link znajdziesz w swojej skrzynce.",
  },
  "email-verified": {
    en: "Email address confirmed. You can sign in now.",
    pl: "Adres e-mail potwierdzony. Możesz się zalogować.",
  },
  "error-verify-link-invalid": {
    en: "The confirmation link is invalid or has expired. Sign in to get a new one.",
    pl: "Link potwierdzający jest nieprawidłowy albo wygasł. Zaloguj się, aby dostać nowy.",
  },
  "emails.email-verification.subject": {
    en: "Confirm your email address",
    pl: "Potwierdź adres e-mail",
  },
  "emails.email-verification.intro": {
    en: "Confirm that this address belongs to you to finish creating your account.",
    pl: "Potwierdź, że ten adres należy do Ciebie, aby dokończyć zakładanie konta.",
  },
  "emails.email-verification.button": {
    en: "Confirm email address",
    pl: "Potwierdź adres e-mail",
  },
  "emails.email-verification.footer": {
    en: "If you did not create an account, ignore this message. The link expires in 24 hours.",
    pl: "Jeśli nie zakładasz konta, zignoruj tę wiadomość. Link wygasa po 24 godzinach.",
  },
};

function at(messages: unknown, key: string): unknown {
  let node = messages;
  for (const segment of key.split(".")) {
    node =
      typeof node === "object" && node !== null
        ? (node as Record<string, unknown>)[segment]
        : undefined;
  }
  return node;
}

describe("email verification messages", () => {
  it.each(Object.entries(EXPECTED))("has auth.%s in English", (key, texts) => {
    expect(at(authEn, key)).toBe(texts.en);
  });

  it.each(Object.entries(EXPECTED))("has auth.%s in Polish", (key, texts) => {
    expect(at(authPl, key)).toBe(texts.pl);
  });
});
