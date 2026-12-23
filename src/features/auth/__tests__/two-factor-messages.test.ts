import { describe, expect, it } from "vitest";
import authEn from "../i18n/en.json";
import authPl from "../i18n/pl.json";

const EXPECTED: Record<string, { en: string; pl: string }> = {
  "two-factor-title": {
    en: "Two-factor authentication",
    pl: "Uwierzytelnianie dwuskładnikowe",
  },
  "two-factor-scan": {
    en: "Scan the code with your authenticator app or enter the key by hand.",
    pl: "Zeskanuj kod w aplikacji uwierzytelniającej albo wpisz klucz ręcznie.",
  },
  "two-factor-code-title": {
    en: "Enter the code from your app",
    pl: "Podaj kod z aplikacji",
  },
  "two-factor-use-backup": {
    en: "Use a backup code",
    pl: "Użyj kodu zapasowego",
  },
  "two-factor-backup-warning": {
    en: "Save these codes in a safe place. Each works once, and you will not see them again.",
    pl: "Zapisz te kody w bezpiecznym miejscu. Każdy działa raz i nie zobaczysz ich ponownie.",
  },
  "two-factor-backup-saved": {
    en: "I have saved the codes",
    pl: "Kody są zapisane",
  },
  "two-factor-other-methods": {
    en: "While this is on, you can sign in only with your password and a code.",
    pl: "Gdy ta opcja jest włączona, zalogujesz się tylko hasłem i kodem.",
  },
  "two-factor-needs-password": {
    en: "Set a password first.",
    pl: "Najpierw ustaw hasło.",
  },
  "error-second-factor": {
    en: "Sign in with your password and a code from your app.",
    pl: "Zaloguj się hasłem i kodem z aplikacji.",
  },
  "error-two-factor-code": {
    en: "The code is wrong or was already used. Check that your phone sets its time automatically.",
    pl: "Kod jest nieprawidłowy albo został już użyty. Sprawdź, czy telefon ustawia czas automatycznie.",
  },
  "error-two-factor-locked": {
    en: "Too many attempts. Try again in 15 minutes.",
    pl: "Zbyt wiele prób. Spróbuj ponownie za 15 minut.",
  },
  "error-two-factor-expired": {
    en: "This sign-in has expired. Sign in again.",
    pl: "Czas na podanie kodu minął. Zaloguj się ponownie.",
  },
  "error-two-factor-rate-limited": {
    en: "Too many attempts in a short time. Wait 10 seconds.",
    pl: "Zbyt wiele prób w krótkim czasie. Odczekaj 10 sekund.",
  },
  "error-two-factor-backup-code": {
    en: "This backup code is wrong or was already used.",
    pl: "Ten kod zapasowy jest nieprawidłowy albo został już użyty.",
  },
  "error-two-factor-password": {
    en: "The password is wrong.",
    pl: "Hasło jest nieprawidłowe.",
  },
  "error-two-factor-already-on": {
    en: "Two-factor authentication is already on. Refresh the page.",
    pl: "Uwierzytelnianie dwuskładnikowe jest już włączone. Odśwież stronę.",
  },
  "error-two-factor-remove-password": {
    en: "Turn off two-factor authentication first.",
    pl: "Najpierw wyłącz uwierzytelnianie dwuskładnikowe.",
  },
  "error-two-factor-email-not-verified": {
    en: "Confirm your email address first.",
    pl: "Najpierw potwierdź swój adres e-mail.",
  },
  "error-two-factor-generic": {
    en: "Something went wrong. Try again.",
    pl: "Coś poszło nie tak. Spróbuj ponownie.",
  },
  "two-factor-description-off": {
    en: "When you sign in with your password, we also ask for a code from an app on your phone.",
    pl: "Przy logowaniu hasłem poprosimy też o kod z aplikacji na telefonie.",
  },
  "two-factor-description-on": {
    en: "On. Backup codes left: {remaining}.",
    pl: "Włączone. Pozostałe kody zapasowe: {remaining}.",
  },
  "two-factor-enable": {
    en: "Turn on",
    pl: "Włącz",
  },
  "two-factor-disable": {
    en: "Turn off",
    pl: "Wyłącz",
  },
  "two-factor-new-codes": {
    en: "Create new backup codes",
    pl: "Utwórz nowe kody zapasowe",
  },
  "two-factor-new-codes-hint": {
    en: "The previous codes will stop working.",
    pl: "Poprzednie kody przestaną działać.",
  },
  "two-factor-password-label": {
    en: "Current password",
    pl: "Obecne hasło",
  },
  "two-factor-key-label": {
    en: "Key",
    pl: "Klucz",
  },
  "two-factor-qr-label": {
    en: "QR code for your authenticator app",
    pl: "Kod QR dla aplikacji uwierzytelniającej",
  },
  "two-factor-code-label": {
    en: "Code from the app",
    pl: "Kod z aplikacji",
  },
  "two-factor-backup-label": {
    en: "Backup code",
    pl: "Kod zapasowy",
  },
  "two-factor-backup-title": {
    en: "Backup codes",
    pl: "Kody zapasowe",
  },
  "two-factor-use-app": {
    en: "Use a code from the app",
    pl: "Użyj kodu z aplikacji",
  },
  "two-factor-confirm": {
    en: "Confirm",
    pl: "Potwierdź",
  },
  "two-factor-lost-phone": {
    en: "No phone and no backup codes? Contact your administrator.",
    pl: "Nie masz telefonu ani kodów zapasowych? Skontaktuj się z administratorem.",
  },
  "two-factor-blocked": {
    en: "Not available while you act as another user.",
    pl: "Niedostępne, gdy działasz jako inny użytkownik.",
  },
  "two-factor-toast-on": {
    en: "Two-factor authentication is on",
    pl: "Uwierzytelnianie dwuskładnikowe jest włączone",
  },
  "two-factor-toast-off": {
    en: "Two-factor authentication is off",
    pl: "Uwierzytelnianie dwuskładnikowe jest wyłączone",
  },
};

describe("two-factor messages", () => {
  it.each(Object.entries(EXPECTED))("has %s in English", (key, texts) => {
    expect((authEn as unknown as Record<string, unknown>)[key]).toBe(texts.en);
  });

  it.each(Object.entries(EXPECTED))("has %s in Polish", (key, texts) => {
    expect((authPl as unknown as Record<string, unknown>)[key]).toBe(texts.pl);
  });
});
