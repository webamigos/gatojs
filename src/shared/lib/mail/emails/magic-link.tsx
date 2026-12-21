import { z } from "zod";
import { defineEmail } from "../define-email";
import { EmailButton, EmailDivider, EmailLayout, EmailText } from "../layout";

export const magicLinkEmail = defineEmail({
  id: "auth.magic-link",
  props: z.object({
    signInUrl: z.string().url(),
    expiresInMinutes: z.number().int(),
  }),
  sensitive: true,
  subject: ({ t }) => t("subject"),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={t("subject")} locale={locale}>
      <EmailText>{t("intro")}</EmailText>
      <EmailButton href={props.signInUrl}>{t("button")}</EmailButton>
      <EmailDivider />
      <EmailText tone="muted">
        {t("footer", { minutes: props.expiresInMinutes })}
      </EmailText>
    </EmailLayout>
  ),
});
