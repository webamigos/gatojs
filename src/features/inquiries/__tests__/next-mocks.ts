import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import contactsMessages from "@/features/contacts/i18n/en.json";
import workflowsMessages from "@/features/workflows/i18n/en.json";
import inquiriesMessages from "../i18n/en.json";

const messages = {
  ...coreMessages,
  contacts: contactsMessages,
  inquiries: inquiriesMessages,
  workflows: workflowsMessages,
};

export const request = { headers: new Headers() };

export const nextHeaders = { headers: async () => request.headers };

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

// WHY: with Redis a slow answer moves the count to the memory of the process, and the count
// of one test would be in two places.
export function withoutRedis<T extends object>(original: T) {
  return { ...original, getRedisClient: async () => null };
}
