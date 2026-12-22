import { defineEmail } from "@/shared/lib/mail/define-email";
import { EmailButton, EmailLayout, EmailText } from "@/shared/lib/mail/layout";
import { endpointDisabledPropsSchema } from "../contracts/disabled-email.schemas";

export const endpointDisabledEmail = defineEmail({
  id: "webhooks.endpoint-disabled",
  props: endpointDisabledPropsSchema,
  subject: ({ props, t }) => t("subject", { description: props.description }),
  render: ({ locale, props, t }) => {
    const { description, host, days, error, url } = props;
    return (
      <EmailLayout preview={t("subject", { description })} locale={locale}>
        <EmailText>
          {days === null
            ? t("body-gone", { host })
            : t("body", { host, days, error: t(`error-${error}`) })}
        </EmailText>
        <EmailButton href={url}>{t("cta")}</EmailButton>
      </EmailLayout>
    );
  },
});
