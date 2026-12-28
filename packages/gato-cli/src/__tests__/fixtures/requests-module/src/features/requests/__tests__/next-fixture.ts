import { createElement, type ComponentProps } from "react";
import { createFormatter, createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import numberingMessages from "@/features/numbering/i18n/en.json";
import numberingPolish from "@/features/numbering/i18n/pl.json";
import workflowsMessages from "@/features/workflows/i18n/en.json";
import workflowsPolish from "@/features/workflows/i18n/pl.json";
import requestsMessages from "../i18n/en.json";
import requestsPolish from "../i18n/pl.json";

export const messages = {
  ...coreMessages,
  numbering: numberingMessages,
  workflows: workflowsMessages,
  requests: requestsMessages,
};

const polishMessages = {
  ...corePolish,
  numbering: numberingPolish,
  workflows: workflowsPolish,
  requests: requestsPolish,
};

export type PageLocale = "en" | "pl";

export function messagesIn(locale: PageLocale) {
  return locale === "pl" ? polishMessages : messages;
}

export const pageLocale: { value: PageLocale } = { value: "en" };

export const pageIntl = {
  getLocale: async () => pageLocale.value,
  setRequestLocale: () => undefined,
  getFormatter: async () =>
    createFormatter({ locale: pageLocale.value, timeZone: "UTC" }),
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: pageLocale.value,
      messages: messagesIn(pageLocale.value),
      namespace: namespace as never,
    }),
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

export const routingForPages = {
  ...routingThatRedirects,
  Link: (props: ComponentProps<"a">) => createElement("a", props),
  usePathname: () => "/requests",
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    refresh: () => undefined,
  }),
};
