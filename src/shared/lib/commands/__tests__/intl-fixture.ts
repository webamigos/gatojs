type Locale = "en" | "pl";

const MESSAGES: Record<Locale, Record<string, Record<string, string>>> = {
  en: {
    core: {
      "errors.service-mode-confirmation-required":
        "Confirm the change in service mode",
      "errors.session-expired": "Your session has expired. Sign in again.",
      "errors.denied": "You do not have permission",
      "errors.invalid-input": "Invalid data",
    },
    organizations: {
      "errors.timezone-invalid": "Invalid time zone",
      "errors.accept-failed": "Could not accept the invitation",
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
    },
    organizations: {
      "errors.timezone-invalid": "Nieprawidłowa strefa czasowa",
      "errors.accept-failed": "Nie udało się przyjąć zaproszenia",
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
