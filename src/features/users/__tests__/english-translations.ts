import { createTranslator } from "use-intl/core";
import coreEn from "@/app/messages/en.json";
import usersEn from "@/features/users/i18n/en.json";

const messages = { ...coreEn, users: usersEn };

export const englishIntlServer = {
  getLocale: async () => "en",
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: "en",
      messages: messages as never,
      namespace: namespace as never,
    }),
};
