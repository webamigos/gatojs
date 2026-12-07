import { readFileSync } from "node:fs";
import { join } from "node:path";

type Locale = "pl" | "en";

export const translationState: { locale: Locale; reject: boolean } = {
  locale: "pl",
  reject: false,
};

const CORE_ERRORS: Record<Locale, Record<string, string>> = {
  pl: {
    "errors.service-mode-confirmation-required":
      "Potwierdź zmianę w trybie serwisowym",
  },
  en: {
    "errors.service-mode-confirmation-required":
      "Confirm the change in service mode",
  },
};

export const translationCalls: string[] = [];

function usersMessages(locale: Locale): Record<string, string> {
  return JSON.parse(
    readFileSync(join(__dirname, "../../../i18n", `${locale}.json`), "utf8"),
  ) as Record<string, string>;
}

export const nextIntlServerDouble = {
  getLocale: async () => translationState.locale,
  getTranslations: async (namespace: string) => {
    translationCalls.push(namespace);
    if (translationState.reject) {
      throw new Error("translations unavailable");
    }
    const tables: Record<string, Record<string, string>> = {
      users: usersMessages(translationState.locale),
      core: CORE_ERRORS[translationState.locale],
    };
    const table = tables[namespace] ?? {};
    return Object.assign((key: string) => table[key] ?? `${namespace}.${key}`, {
      has: (key: string) => key in table,
    });
  },
};
