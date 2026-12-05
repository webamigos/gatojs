import { readFileSync } from "node:fs";
import { join } from "node:path";

type Locale = "pl" | "en";

export const translationState: { locale: Locale; reject: boolean } = {
  locale: "pl",
  reject: false,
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
    const table =
      namespace === "users" ? usersMessages(translationState.locale) : {};
    return (key: string) =>
      (table as Record<string, string>)[key] ?? `${namespace}.${key}`;
  },
};
