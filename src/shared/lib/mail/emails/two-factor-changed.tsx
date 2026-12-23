import { z } from "zod";
import { defineEmail } from "../define-email";
import { EmailDivider, EmailLayout, EmailText } from "../layout";

export const twoFactorChangedEmail = defineEmail({
  id: "auth.two-factor-changed",
  props: z.object({
    change: z.enum([
      "enabled",
      "disabled",
      "backup-codes-regenerated",
      "backup-code-used",
      "reset",
    ]),
    remaining: z.number().int().nonnegative().nullable(),
    otherSessionsEnded: z.boolean(),
  }),
  subject: ({ t }) => t("subject"),
  render: ({ locale, props, t }) => {
    const change = t(props.change, { remaining: props.remaining ?? "-" });
    return (
      <EmailLayout preview={t("subject")} locale={locale}>
        <EmailText>
          {props.otherSessionsEnded
            ? `${change} ${t("sessions-ended")}`
            : change}
        </EmailText>
        <EmailDivider />
        <EmailText tone="muted">{t("footer")}</EmailText>
      </EmailLayout>
    );
  },
});
