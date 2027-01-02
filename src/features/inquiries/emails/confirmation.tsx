import { z } from "zod";
import { defineEmail } from "@/shared/lib/mail/define-email";
import { EmailLayout, EmailText } from "@/shared/lib/mail/layout";

export const confirmationEmail = defineEmail({
  id: "inquiries.confirmation",
  props: z.object({ organization: z.string() }),
  subject: ({ props, t }) => t("subject", props),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={t("subject", props)} locale={locale}>
      <EmailText>{t("body", props)}</EmailText>
      <EmailText tone="muted">{t("not-you")}</EmailText>
    </EmailLayout>
  ),
});
