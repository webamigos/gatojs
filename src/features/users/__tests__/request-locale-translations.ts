import { createTranslator } from "use-intl/core";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";

const messages = {
  en: { ...coreEn, users: usersEn },
  pl: { ...corePl, users: usersPl },
};

export const requestLocale: { current: "en" | "pl" } = { current: "en" };

export const requestLocaleIntlServer = {
  getLocale: async () => requestLocale.current,
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: requestLocale.current,
      messages: messages[requestLocale.current] as never,
      namespace: namespace as never,
    }),
};
