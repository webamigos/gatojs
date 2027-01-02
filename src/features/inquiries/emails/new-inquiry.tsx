import { z } from "zod";
import { defineEmail } from "@/shared/lib/mail/define-email";
import { EmailButton, EmailLayout, EmailText } from "@/shared/lib/mail/layout";

export const newInquiryEmail = defineEmail({
  id: "inquiries.new-inquiry",
  props: z.object({ url: z.url() }),
  subject: ({ t }) => t("subject"),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={t("body")} locale={locale}>
      <EmailText>{t("body")}</EmailText>
      <EmailButton href={props.url}>{t("cta")}</EmailButton>
    </EmailLayout>
  ),
});
