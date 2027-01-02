import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import catalogMessages from "@/features/catalog/i18n/en.json";
import contactsMessages from "@/features/contacts/i18n/en.json";
import numberingMessages from "@/features/numbering/i18n/en.json";
import shareLinksMessages from "@/features/share-links/i18n/en.json";
import workflowsMessages from "@/features/workflows/i18n/en.json";
import quotesMessages from "../i18n/en.json";

const messages = {
  ...coreMessages,
  catalog: catalogMessages,
  contacts: contactsMessages,
  numbering: numberingMessages,
  quotes: quotesMessages,
  "share-links": shareLinksMessages,
  workflows: workflowsMessages,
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

export {
  routingThatRedirects,
  routingWithLinks,
} from "@/features/catalog/__tests__/next-fixture";
