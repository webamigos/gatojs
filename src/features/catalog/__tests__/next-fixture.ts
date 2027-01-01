import { createTranslator } from "next-intl";
import { createElement, type ComponentProps } from "react";
import coreMessages from "@/app/messages/en.json";
import contactsMessages from "@/features/contacts/i18n/en.json";
import catalogMessages from "../i18n/en.json";

export const messages = {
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

export const routingWithLinks = {
  ...routingThatRedirects,
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  usePathname: () => "/catalog/products",
  Link: (props: ComponentProps<"a">) => createElement("a", props),
};
