import { z } from "zod";
import { defineEmail } from "../define-email";
import { EmailButton, EmailDivider, EmailLayout, EmailText } from "../layout";

export const emailVerificationEmail = defineEmail({
  id: "auth.email-verification",
  props: z.object({ verifyUrl: z.string().url() }),
  sensitive: true,
  subject: ({ t }) => t("subject"),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={t("subject")} locale={locale}>
      <EmailText>{t("intro")}</EmailText>
      <EmailButton href={props.verifyUrl}>{t("button")}</EmailButton>
      <EmailDivider />
      <EmailText tone="muted">{t("footer")}</EmailText>
    </EmailLayout>
  ),
});
