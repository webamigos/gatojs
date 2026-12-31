import { createIntlMock } from "@/shared/lib/commands/__tests__/intl-fixture";

type Locale = "en" | "pl";

const UPLOADS_MESSAGES: Record<Locale, Record<string, string>> = {
  en: {
    "errors.delete-failed": "Could not delete the file",
    "errors.delete-denied": "You do not have permission to delete this file",
    "errors.not-found": "The file was not found",
  },
  pl: {
    "errors.delete-failed": "Nie udało się usunąć pliku",
    "errors.delete-denied": "Brak uprawnień do usunięcia pliku",
    "errors.not-found": "Nie znaleziono pliku",
  },
};

interface IntlState {
  locale: Locale;
  failTranslations: boolean;
  translationCalls: number;
}

type TranslationsArgument = string | { namespace?: string; locale?: string };

export function createUploadsIntlMock(state: IntlState) {
  const base = createIntlMock(state);
  return {
    getLocale: base.getLocale,
    getTranslations: async (argument?: TranslationsArgument) => {
      const namespace =
        typeof argument === "string" ? argument : argument?.namespace;
      if (namespace !== "uploads") {
        return base.getTranslations(argument);
      }
      state.translationCalls += 1;
      if (state.failTranslations) {
        throw new Error("translations unavailable");
      }
      const requested =
        typeof argument === "object" ? argument.locale : undefined;
      const locale: Locale =
        requested === "pl" || requested === "en" ? requested : state.locale;
      const table = UPLOADS_MESSAGES[locale];
      const translate = (key: string) => table[key] ?? `uploads.${key}`;
      return Object.assign(translate, {
        has: (key: string) => key in table,
        raw: translate,
        rich: translate,
        markup: translate,
      });
    },
  };
}
