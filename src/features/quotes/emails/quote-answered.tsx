import { z } from "zod";
import {
  defineEmail,
  type EmailTranslator,
} from "@/shared/lib/mail/define-email";
import { EmailButton, EmailLayout, EmailText } from "@/shared/lib/mail/layout";

const propsSchema = z.object({
  number: z.string(),
  answer: z.enum(["accepted", "rejected"]),
  url: z.url(),
});

function subjectOf(
  { number, answer }: z.output<typeof propsSchema>,
  t: EmailTranslator,
): string {
  return t(`subject-${answer}`, { number });
}

export const quoteAnsweredEmail = defineEmail({
  id: "quotes.quote-answered",
  props: propsSchema,
  subject: ({ props, t }) => subjectOf(props, t),
  render: ({ locale, props, t }) => (
    <EmailLayout preview={subjectOf(props, t)} locale={locale}>
      <EmailText>{subjectOf(props, t)}</EmailText>
      <EmailButton href={props.url}>{t("cta")}</EmailButton>
    </EmailLayout>
  ),
});
