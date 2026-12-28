import {
  defineEmail,
  type EmailTranslator,
} from "@/shared/lib/mail/define-email";
import { EmailButton, EmailLayout, EmailText } from "@/shared/lib/mail/layout";
import {
  waitingDigestPropsSchema,
  type WaitingDigestProps,
} from "../contracts/waiting-digest.schemas";

function subjectOf({ total }: WaitingDigestProps, t: EmailTranslator): string {
  return total === null ? t("subject-limited") : t("subject", { count: total });
}

function moreText(
  { total, records }: WaitingDigestProps,
  t: EmailTranslator,
): string | null {
  if (total === null) {
    return t("more-limited");
  }
  const more = total - records.length;
  return more > 0 ? t("more", { count: more }) : null;
}

export const waitingDigestEmail = defineEmail({
  id: "workflows.waiting-digest",
  props: waitingDigestPropsSchema,
  subject: ({ props, t }) => subjectOf(props, t),
  render: ({ locale, props, t }) => {
    const more = moreText(props, t);
    return (
      <EmailLayout preview={subjectOf(props, t)} locale={locale}>
        <EmailText>{t("intro")}</EmailText>
        {props.records.map(({ kind, label, days, url }) => (
          <EmailText key={url}>
            <a
              href={url}
              style={{
                color: "inherit",
                fontWeight: 600,
                overflowWrap: "anywhere",
              }}
            >
              {label}
            </a>
            <br />
            <span style={{ fontSize: 14 }}>
              {kind} · {t("days", { days })}
            </span>
          </EmailText>
        ))}
        {more !== null && <EmailText>{more}</EmailText>}
        {props.incomplete && (
          <EmailText tone="muted">{t("incomplete")}</EmailText>
        )}
        <EmailButton href={props.listUrl}>{t("cta")}</EmailButton>
        <EmailText tone="muted">{t("turn-off")}</EmailText>
      </EmailLayout>
    );
  },
});
