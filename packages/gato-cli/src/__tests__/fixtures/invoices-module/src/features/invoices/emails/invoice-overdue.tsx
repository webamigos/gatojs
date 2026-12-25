import {
  defineEmail,
  type LocalizedMessages,
} from "@/shared/lib/mail/define-email";
import { EmailLayout, EmailText } from "@/shared/lib/mail/layout";
import { invoiceOverduePropsSchema } from "../contracts/invoice-emails.schemas";

interface InvoiceOverdueMessages {
  subject: string;
  body: string;
}

const messages: LocalizedMessages<InvoiceOverdueMessages> = {
  en: {
    subject: "Your invoice is overdue",
    body: "Please pay this invoice:",
  },
};

export const invoiceOverdueEmail = defineEmail({
  id: "invoices.invoice-overdue",
  props: invoiceOverduePropsSchema,
  messages,
  subject: ({ messages: text }) => text.subject,
  render: ({ locale, messages: text, props }) => (
    <EmailLayout preview={text.subject} locale={locale}>
      <EmailText>{`${text.body} ${props.number} (${props.days})`}</EmailText>
    </EmailLayout>
  ),
});
