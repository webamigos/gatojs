import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../en.json";
import pl from "../pl.json";

const EXPECTED: Record<string, { pl: string; en: string }> = {
  "magic-link-submit": {
    pl: "Wyślij mi link do logowania",
    en: "Email me a sign-in link",
  },
  "magic-link-divider": { pl: "lub", en: "or" },
  "sign-in-description-magic-link": {
    pl: "Podaj adres e-mail, a wyślemy Ci link do logowania.",
    en: "Enter your email and we will send you a sign-in link.",
  },
  "magic-link-sent-title": { pl: "Sprawdź skrzynkę", en: "Check your inbox" },
  "magic-link-resend": { pl: "Wyślij ponownie", en: "Send again" },
  "magic-link-resend-in": {
    pl: "Wyślij ponownie za {seconds} s",
    en: "Send again in {seconds} s",
  },
  "magic-link-change-email": {
    pl: "Użyj innego adresu e-mail",
    en: "Use a different email",
  },
  "magic-link-continue-title": {
    pl: "Dokończ logowanie",
    en: "Finish signing in",
  },
  "magic-link-continue-description": {
    pl: "Ten link zaloguje Cię jako {email}. Jeśli to nie Twoje konto, nie kontynuuj.",
    en: "This link signs you in as {email}. If this is not your account, do not continue.",
  },
  "magic-link-continue": {
    pl: "Kontynuuj jako {email}",
    en: "Continue as {email}",
  },
  "magic-link-not-me": { pl: "To nie ja", en: "This is not me" },
  "error-magic-link-invalid": {
    pl: "Ten link do logowania wygasł albo został już użyty. Poproś o nowy.",
    en: "This sign-in link has expired or was already used. Request a new one.",
  },
  "error-magic-link-impersonating": {
    pl: "Zakończ działanie jako inny użytkownik, zanim użyjesz linku do logowania.",
    en: "Stop acting as another user before you use a sign-in link.",
  },
  "error-magic-link-generic": {
    pl: "Nie udało się zalogować tym linkiem. Poproś o nowy.",
    en: "Could not sign you in with this link. Request a new one.",
  },
  "error-magic-link-rate-limited": {
    pl: "Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie.",
    en: "Too many attempts. Wait a minute and try again.",
  },
  "magic-link-invalid-title": {
    pl: "Ten link już nie działa",
    en: "This link no longer works",
  },
  "magic-link-method": { pl: "Link e-mail", en: "Email link" },
  "magic-link-method-hint": {
    pl: "Zawsze dostępna: logujesz się linkiem wysłanym na Twój adres e-mail.",
    en: "Always available: you sign in with a link sent to your email address.",
  },
  "error-password-sign-in-disabled": {
    pl: "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
    en: "Password sign-in is turned off. Use a sign-in link.",
  },
};

const EXPECTED_EMAIL: Record<string, { pl: string; en: string }> = {
  subject: { pl: "Twój link do logowania", en: "Your sign-in link" },
  intro: {
    pl: "Kliknij przycisk poniżej, aby się zalogować.",
    en: "Click the button below to sign in.",
  },
  button: { pl: "Zaloguj się", en: "Sign in" },
  footer: {
    pl: "Link działa jeden raz, przez {minutes, plural, one {# minutę} few {# minuty} many {# minut} other {# minuty}}. Kto go otworzy, zaloguje się na Twoje konto, więc nie przekazuj tej wiadomości. Jeśli nie prosiłeś o link, zignoruj ją.",
    en: "The link works once, for {minutes, plural, one {# minute} other {# minutes}}. Whoever opens it signs in to your account, so do not forward this message. If you did not ask for it, ignore it.",
  },
};

type Catalog = Record<string, unknown>;

const catalogs: Record<"pl" | "en", Catalog> = { pl, en };

function magicLinkEmail(locale: "pl" | "en"): Record<string, unknown> {
  const emails = catalogs[locale].emails as Record<string, unknown>;
  return (emails["magic-link"] ?? {}) as Record<string, unknown>;
}

function translate(
  locale: "pl" | "en",
  key: string,
  values: Record<string, string | number>,
): string {
  const t = createTranslator({
    locale,
    messages: { auth: catalogs[locale] } as Record<
      string,
      Record<string, string>
    >,
    namespace: "auth",
  } as never) as unknown as (key: string, values: object) => string;
  return t(key, values);
}

describe("magic link messages: texts", () => {
  it.each(Object.entries(EXPECTED))("has %s in Polish", (key, texts) => {
    expect(catalogs.pl[key]).toBe(texts.pl);
  });

  it.each(Object.entries(EXPECTED))("has %s in English", (key, texts) => {
    expect(catalogs.en[key]).toBe(texts.en);
  });

  it.each(Object.entries(EXPECTED_EMAIL))(
    "has emails.magic-link.%s in Polish",
    (key, texts) => {
      expect(magicLinkEmail("pl")[key]).toBe(texts.pl);
    },
  );

  it.each(Object.entries(EXPECTED_EMAIL))(
    "has emails.magic-link.%s in English",
    (key, texts) => {
      expect(magicLinkEmail("en")[key]).toBe(texts.en);
    },
  );

  it("has the same magic link mail keys in both locales", () => {
    expect(Object.keys(magicLinkEmail("pl")).sort()).toEqual([
      "button",
      "footer",
      "intro",
      "subject",
    ]);
    expect(Object.keys(magicLinkEmail("en")).sort()).toEqual([
      "button",
      "footer",
      "intro",
      "subject",
    ]);
  });
});

describe("auth.magic-link-sent formatted", () => {
  it("keeps the Polish plural source text", () => {
    expect(catalogs.pl["magic-link-sent"]).toBe(
      "Jeśli adres {email} może się tu logować, wysłaliśmy na niego link. Link działa przez {minutes, plural, one {# minutę} few {# minuty} many {# minut} other {# minuty}}.",
    );
  });

  it.each([
    [
      1,
      "If a@b.co can sign in here, a link is on its way. It works for 1 minute.",
    ],
    [
      15,
      "If a@b.co can sign in here, a link is on its way. It works for 15 minutes.",
    ],
  ] as const)(
    "reads the English text pluralised for %i",
    (minutes, expected) => {
      expect(
        translate("en", "magic-link-sent", { email: "a@b.co", minutes }),
      ).toBe(expected);
    },
  );

  it.each([
    [
      1,
      "Jeśli adres jan@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 1 minutę.",
    ],
    [
      15,
      "Jeśli adres jan@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 15 minut.",
    ],
    [
      5,
      "Jeśli adres jan@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 5 minut.",
    ],
    [
      22,
      "Jeśli adres jan@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 22 minuty.",
    ],
  ] as const)("reads the Polish text for %i minutes", (minutes, expected) => {
    expect(
      translate("pl", "magic-link-sent", {
        email: "jan@example.com",
        minutes,
      }),
    ).toBe(expected);
  });
});

describe("auth.emails.magic-link.footer formatted", () => {
  it.each([
    [
      "en",
      1,
      "The link works once, for 1 minute. Whoever opens it signs in to your account, so do not forward this message. If you did not ask for it, ignore it.",
    ],
    [
      "en",
      15,
      "The link works once, for 15 minutes. Whoever opens it signs in to your account, so do not forward this message. If you did not ask for it, ignore it.",
    ],
    [
      "pl",
      15,
      "Link działa jeden raz, przez 15 minut. Kto go otworzy, zaloguje się na Twoje konto, więc nie przekazuj tej wiadomości. Jeśli nie prosiłeś o link, zignoruj ją.",
    ],
    [
      "pl",
      22,
      "Link działa jeden raz, przez 22 minuty. Kto go otworzy, zaloguje się na Twoje konto, więc nie przekazuj tej wiadomości. Jeśli nie prosiłeś o link, zignoruj ją.",
    ],
  ] as const)(
    "reads the %s text for %i minutes",
    (locale, minutes, expected) => {
      expect(translate(locale, "emails.magic-link.footer", { minutes })).toBe(
        expected,
      );
    },
  );
});

describe("auth.magic-link-continue formatted", () => {
  it.each([
    ["en", "Continue as jan@example.com"],
    ["pl", "Kontynuuj jako jan@example.com"],
  ] as const)("reads the %s text", (locale, expected) => {
    expect(
      translate(locale, "magic-link-continue", { email: "jan@example.com" }),
    ).toBe(expected);
  });
});
