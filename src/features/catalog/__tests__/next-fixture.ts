import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import contactsMessages from "@/features/contacts/i18n/en.json";
import catalogMessages from "../i18n/en.json";

const messages = {
  ...coreMessages,
  catalog: catalogMessages,
  contacts: contactsMessages,
};

export const englishIntl = {
  getLocale: async () => "en",
  setRequestLocale: () => undefined,
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: "en",
      messages,
      namespace: namespace as never,
    }),
};

export const routingThatRedirects = {
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
};
