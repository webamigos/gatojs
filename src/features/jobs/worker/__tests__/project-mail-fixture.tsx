import { z } from "zod";
import { defineEmail } from "@/shared/lib/mail/define-email";
import { EmailButton, EmailLayout, EmailText } from "@/shared/lib/mail/layout";

export const projectReminderEmail = defineEmail({
  id: "probe.reminder",
  props: z.object({ tickets: z.array(z.string()), url: z.string() }),
  subject: ({ t }) => t("subject"),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={t("subject")} locale={locale}>
      <>
        {props.tickets.map((ticket) => (
          <EmailText key={ticket}>{ticket}</EmailText>
        ))}
      </>
      <EmailButton href={props.url}>{t("button")}</EmailButton>
    </EmailLayout>
  ),
});
