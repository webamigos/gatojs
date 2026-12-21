import { z } from "zod";
import { appName } from "@/shared/lib/app/identity";
import { defineEmail } from "../define-email";
import { EmailButton, EmailDivider, EmailLayout, EmailText } from "../layout";

export const welcomeSignInEmail = defineEmail({
  id: "users.welcome-sign-in",
  props: z.object({
    name: z.string().optional(),
    signInUrl: z.string().url(),
  }),
  subject: ({ t }) => t("subject", { projectName: appName() }),
  render: ({ locale, props, t }) => (
    <EmailLayout
      preview={t("subject", { projectName: appName() })}
      locale={locale}
    >
      <EmailText>
        {props.name
          ? t("greeting-with-name", { name: props.name })
          : t("greeting")}
      </EmailText>
      <EmailText>{t("body", { projectName: appName() })}</EmailText>
      <EmailButton href={props.signInUrl}>{t("button")}</EmailButton>
      <EmailDivider />
      <EmailText tone="muted">{t("footer")}</EmailText>
    </EmailLayout>
  ),
});
