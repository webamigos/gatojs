type Locale = "en" | "pl";

const MESSAGES: Record<Locale, Record<string, Record<string, string>>> = {
  en: {
    core: {
      "errors.service-mode-confirmation-required":
        "Confirm the change in service mode",
      "errors.session-expired": "Your session has expired. Sign in again.",
      "errors.denied": "You do not have permission",
      "errors.invalid-input": "Invalid data",
      "errors.impersonation-blocked":
        "This action is not available while you act as another user. Return to your own account first.",
    },
    organizations: {
      "errors.invitation-invalid": "Invalid invitation",
      "errors.sign-in-required": "Sign in to accept the invitation",
      "errors.accept-failed": "Could not accept the invitation",
      "errors.no-access": "You do not have access to this organization",
      "errors.timezone-failed": "Could not change the time zone",
      "errors.timezone-denied":
        "You do not have permission to change the organization settings",
      "errors.timezone-invalid": "Invalid time zone",
      "errors.invitation-resend-failed": "Could not send the invitation again",
      "errors.invitation-not-pending":
        "This invitation is no longer pending. Refresh the page.",
      "errors.invitation-already-member":
        "This person is already a member of the organization",
      "errors.invitation-other-active":
        "Another invitation for this address is still valid. Send that one again or cancel it.",
      "errors.invitation-resend-limit":
        "This invitation was sent recently. Try again later.",
    },
    account: {
      "errors.name-invalid": "Enter your full name (1 to 100 characters).",
      "errors.name-save-failed": "Could not save your name.",
    },
    auth: {
      "errors.password-change-failed":
        "Could not change the password. Check your current password.",
      "errors.password-sign-in-disabled":
        "Password sign-in is turned off. Use a sign-in link.",
    },
    users: {
      "errors.self": "You cannot do this to your own account",
      "errors.ban-failed": "Could not suspend the account",
    },
  },
  pl: {
    core: {
      "errors.service-mode-confirmation-required":
        "Potwierdź zmianę w trybie serwisowym",
      "errors.session-expired": "Sesja wygasła. Zaloguj się ponownie.",
      "errors.denied": "Brak uprawnień",
      "errors.invalid-input": "Nieprawidłowe dane",
      "errors.impersonation-blocked":
        "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.",
    },
    organizations: {
      "errors.invitation-invalid": "Nieprawidłowe zaproszenie",
      "errors.sign-in-required": "Zaloguj się, aby przyjąć zaproszenie",
      "errors.accept-failed": "Nie udało się przyjąć zaproszenia",
      "errors.no-access": "Brak dostępu do organizacji",
      "errors.timezone-failed": "Nie udało się zmienić strefy czasowej",
      "errors.timezone-denied": "Brak uprawnień do zmiany ustawień organizacji",
      "errors.timezone-invalid": "Nieprawidłowa strefa czasowa",
      "errors.invitation-resend-failed":
        "Nie udało się ponownie wysłać zaproszenia",
      "errors.invitation-not-pending":
        "To zaproszenie nie jest już oczekujące. Odśwież stronę.",
      "errors.invitation-already-member": "Ta osoba już należy do organizacji",
      "errors.invitation-other-active":
        "Dla tego adresu istnieje inne ważne zaproszenie. Wyślij ponownie tamto albo je anuluj.",
      "errors.invitation-resend-limit":
        "To zaproszenie wysłano niedawno. Spróbuj ponownie później.",
    },
    account: {
      "errors.name-invalid": "Podaj imię i nazwisko (od 1 do 100 znaków).",
      "errors.name-save-failed": "Nie udało się zapisać imienia i nazwiska.",
    },
    auth: {
      "errors.password-change-failed":
        "Nie udało się zmienić hasła. Sprawdź aktualne hasło.",
      "errors.password-sign-in-disabled":
        "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
    },
    users: {
      "errors.self": "Nie możesz wykonać tej akcji na własnym koncie",
      "errors.ban-failed": "Nie udało się zawiesić konta",
    },
  },
};

interface IntlState {
  locale: Locale;
  failTranslations: boolean;
  translationCalls: number;
}

type TranslationsArgument = string | { namespace?: string; locale?: string };

export function createIntlMock(state: IntlState) {
  return {
    getLocale: async () => state.locale,
    getTranslations: async (argument?: TranslationsArgument) => {
      state.translationCalls += 1;
      if (state.failTranslations) {
        throw new Error("translations unavailable");
      }
      const namespace =
        typeof argument === "string" ? argument : (argument?.namespace ?? "");
      const requested =
        typeof argument === "object" ? argument.locale : undefined;
      const locale: Locale =
        requested === "pl" || requested === "en" ? requested : state.locale;
      const table = MESSAGES[locale][namespace] ?? {};
      const translate = (key: string) => table[key] ?? `${namespace}.${key}`;
      return Object.assign(translate, {
        has: (key: string) => key in table,
        raw: translate,
        rich: translate,
        markup: translate,
      });
    },
  };
}
