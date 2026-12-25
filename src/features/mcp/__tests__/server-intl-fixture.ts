import { createTranslator } from "next-intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import mcpEn from "../i18n/en.json";
import mcpPl from "../i18n/pl.json";

export type TestLocale = "en" | "pl";

export const MESSAGES = {
  en: { ...coreEn, mcp: mcpEn },
  pl: { ...corePl, mcp: mcpPl },
};

type TranslationsArgument =
  string | { namespace?: string; locale?: string } | undefined;

export function serverIntl(state: { locale: TestLocale }) {
  return {
    setRequestLocale: () => undefined,
    getLocale: async () => state.locale,
    getTranslations: async (argument: TranslationsArgument) =>
      createTranslator({
        locale: state.locale,
        messages: MESSAGES[state.locale] as unknown as Record<string, never>,
        namespace: (typeof argument === "string"
          ? argument
          : argument?.namespace) as never,
      }),
  };
}
