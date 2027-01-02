import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import catalogMessages from "@/features/catalog/i18n/en.json";
import contactsMessages from "@/features/contacts/i18n/en.json";
import numberingMessages from "@/features/numbering/i18n/en.json";
import shareLinksMessages from "@/features/share-links/i18n/en.json";
import workflowsMessages from "@/features/workflows/i18n/en.json";
import quotesMessages from "../i18n/en.json";
import quotesPolish from "../i18n/pl.json";

const MESSAGES = {
  en: {
    ...coreMessages,
    catalog: catalogMessages,
    contacts: contactsMessages,
    numbering: numberingMessages,
    quotes: quotesMessages,
    "share-links": shareLinksMessages,
    workflows: workflowsMessages,
  },
  pl: { ...corePolish, quotes: quotesPolish },
};

type Asked = string | { locale: keyof typeof MESSAGES; namespace: string };

export const englishIntl = {
  getLocale: async () => "en",
  setRequestLocale: () => undefined,
  getTranslations: async (asked: Asked) => {
    const { locale, namespace } =
      typeof asked === "string"
        ? { locale: "en" as const, namespace: asked }
        : asked;
    return createTranslator({
      locale,
      messages: MESSAGES[locale],
      namespace: namespace as never,
    });
  },
};

export {
  routingThatRedirects,
  routingWithLinks,
} from "@/features/catalog/__tests__/next-fixture";
