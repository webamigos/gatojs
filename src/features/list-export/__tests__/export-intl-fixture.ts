import { createTranslator } from "next-intl";
import listExportEn from "../i18n/en.json";
import listExportPl from "../i18n/pl.json";

type TestLocale = "en" | "pl";

export const MESSAGES = {
  en: {
    "list-export": listExportEn,
    customers: {
      "export-list": "Customers",
      "export-list-name": "Name",
      "export-list-city": "City",
      "export-list-active": "Active",
      "export-list-joined": "Joined",
      role: { of: "Customer {name}" },
    },
    organizations: {
      "export-people": "People",
      "export-people-email": "E-mail",
      "export-people-owner": "Owner",
      "export-people-joined": "Joined",
      "export-invites": "Invitations",
      "export-invites-email": "E-mail",
    },
  },
  pl: {
    "list-export": listExportPl,
    customers: {
      "export-list": "Klienci – Łódź",
      "export-list-name": "Nazwa",
      "export-list-city": "Miasto",
      "export-list-active": "Aktywny",
      "export-list-joined": "Dołączenie",
      role: { of: "Klient {name}" },
    },
    organizations: {
      "export-people": "Osoby",
      "export-people-email": "E-mail",
      "export-people-owner": "Właściciel",
      "export-people-joined": "Dołączenie",
      "export-invites": "Zaproszenia",
      "export-invites-email": "E-mail",
    },
  },
};

type TranslationsArgument =
  string | { namespace?: string; locale?: string } | undefined;

function requestedLocale(argument: TranslationsArgument): TestLocale {
  return typeof argument === "object" && argument.locale === "en" ? "en" : "pl";
}

export const exportIntl = {
  getLocale: async () => "pl",
  getTranslations: async (argument?: TranslationsArgument) => {
    const locale = requestedLocale(argument);
    return createTranslator({
      locale,
      messages: MESSAGES[locale] as unknown as Record<string, never>,
      namespace: (typeof argument === "string"
        ? argument
        : argument?.namespace) as never,
      onError: (error) => {
        throw error;
      },
    });
  },
};

export const exportMessages = {
  loadMessages: async (locale: TestLocale) => MESSAGES[locale],
};
