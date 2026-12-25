import { defineEmail } from "@/shared/lib/mail/define-email";
import { EmailLayout, EmailText } from "@/shared/lib/mail/layout";
import { invoiceIssuedPropsSchema } from "../contracts/invoice-emails.schemas";

export const invoiceIssuedEmail = defineEmail({
  id: "invoices.invoice-issued",
  props: invoiceIssuedPropsSchema,
  subject: ({ props, t }) => t("subject", { number: props.number }),
  render: ({ locale, props, t }) => (
    <EmailLayout
      preview={t("subject", { number: props.number })}
      locale={locale}
    >
      <EmailText>{t("body", { number: props.number })}</EmailText>
    </EmailLayout>
  ),
});
