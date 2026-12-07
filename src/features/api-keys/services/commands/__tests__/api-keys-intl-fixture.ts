import { createIntlMock } from "@/shared/lib/commands/__tests__/intl-fixture";

type Locale = "en" | "pl";

const API_KEYS_MESSAGES: Record<Locale, Record<string, string>> = {
  en: {
    "errors.create-failed": "Could not create the key",
    "errors.limit-reached": "The limit of 10 active keys has been reached",
    "errors.revoke-failed": "Could not revoke the key",
    "errors.delete-failed": "Could not delete the key",
    "errors.key-not-found": "Key not found",
  },
  pl: {
    "errors.create-failed": "Nie udało się utworzyć klucza",
    "errors.limit-reached": "Osiągnięto limit 10 aktywnych kluczy",
    "errors.revoke-failed": "Nie udało się unieważnić klucza",
    "errors.delete-failed": "Nie udało się usunąć klucza",
    "errors.key-not-found": "Nie znaleziono klucza",
  },
};

interface IntlState {
  locale: Locale;
  failTranslations: boolean;
  translationCalls: number;
}

type TranslationsArgument = string | { namespace?: string; locale?: string };

export function createApiKeysIntlMock(state: IntlState) {
  const base = createIntlMock(state);
  return {
    getLocale: base.getLocale,
    getTranslations: async (argument?: TranslationsArgument) => {
      const namespace =
        typeof argument === "string" ? argument : argument?.namespace;
      if (namespace !== "api-keys") {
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
      const table = API_KEYS_MESSAGES[locale];
      const translate = (key: string) => table[key] ?? `api-keys.${key}`;
      return Object.assign(translate, {
        has: (key: string) => key in table,
        raw: translate,
        rich: translate,
        markup: translate,
      });
    },
  };
}
