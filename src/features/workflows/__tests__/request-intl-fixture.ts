import { createTranslator } from "next-intl";
import workflowsEn from "../i18n/en.json";
import workflowsPl from "../i18n/pl.json";

export type TestLocale = "en" | "pl";

type TranslationsArgument =
  string | { namespace?: string; locale?: string } | undefined;

export const MESSAGES = {
  en: {
    requests: {
      "status-draft": "Draft",
      "status-submitted": "Submitted",
      "status-approved": "Approved",
      "status-cancelled": "Cancelled",
      "transition-submit": "Submit",
      "transition-approve": "Approve",
      "transition-cancel": "Cancel",
      order: "Order",
      "status-planned": "Planned",
      "status-open": "Open",
      "status-closed": "Closed",
      payment: { waiting: "Waiting", paid: "Paid", pay: "Pay" },
    },
    invoices: {
      invoice: "Invoice",
      "status-draft": "Draft",
      "status-submitted": "Submitted",
      "status-approved": "Approved",
      "status-rejected": "Rejected",
      "transition-submit": "Submit",
      "transition-approve": "Approve",
      "transition-reject": "Reject",
      "transition-withdraw": "Withdraw",
      "status-paid": "Paid",
      "transition-mark-paid": "Mark as paid",
      "field-paid-on": "Payment date",
      "field-method": "Method",
      "method-transfer": "Transfer",
      "method-card": "Card",
      "field-note": "Note",
      "field-sent": "Invoice sent",
      "field-fee": "Fee",
      "field-lines": "Lines",
    },
    workflows: workflowsEn,
  },
  pl: {
    requests: {
      "status-draft": "Szkic",
      "status-submitted": "Złożony",
      "status-approved": "Zatwierdzony",
      "status-cancelled": "Anulowany",
      "transition-submit": "Złóż",
      "transition-approve": "Zatwierdź",
      "transition-cancel": "Anuluj",
      order: "Zamówienie",
      "status-planned": "Planowane",
      "status-open": "Otwarte",
      "status-closed": "Zamknięte",
      payment: { waiting: "Oczekuje", paid: "Opłacony", pay: "Opłać" },
    },
    invoices: {
      invoice: "Faktura",
      "status-draft": "Szkic",
      "status-submitted": "Złożona",
      "status-approved": "Zatwierdzona",
      "status-rejected": "Odrzucona",
      "transition-submit": "Złóż",
      "transition-approve": "Zatwierdź",
      "transition-reject": "Odrzuć",
      "transition-withdraw": "Wycofaj",
      "status-paid": "Opłacona",
      "transition-mark-paid": "Oznacz jako opłaconą",
      "field-paid-on": "Data płatności",
      "field-method": "Metoda",
      "method-transfer": "Przelew",
      "method-card": "Karta",
      "field-note": "Notatka",
      "field-sent": "Faktura wysłana",
      "field-fee": "Opłata",
      "field-lines": "Pozycje",
    },
    workflows: workflowsPl,
  },
};

export const requestLocale = { value: "en" as TestLocale };

export const serverIntl = {
  getLocale: async () => requestLocale.value,
  getMessages: async () => MESSAGES[requestLocale.value],
  getTranslations: async (argument: TranslationsArgument) =>
    createTranslator({
      locale: requestLocale.value,
      messages: MESSAGES[requestLocale.value] as unknown as Record<
        string,
        never
      >,
      namespace: (typeof argument === "string"
        ? argument
        : argument?.namespace) as never,
    }),
};
