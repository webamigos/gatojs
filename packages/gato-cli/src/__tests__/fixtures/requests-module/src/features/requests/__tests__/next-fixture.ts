import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import numberingMessages from "@/features/numbering/i18n/en.json";
import requestsMessages from "../i18n/en.json";

const messages = {
  ...coreMessages,
  numbering: numberingMessages,
  requests: requestsMessages,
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
