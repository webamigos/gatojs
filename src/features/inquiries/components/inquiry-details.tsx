import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { SectionCard } from "./section-card";

interface DetailProps {
  label: string;
  isWide?: boolean;
  children: ReactNode;
}

function Detail({ label, isWide = false, children }: DetailProps) {
  return (
    <div className={isWide ? "sm:col-span-2" : undefined}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere whitespace-pre-line">{children}</dd>
    </div>
  );
}

interface InquiryDetailsViewProps {
  inquiry: InquiryDetails;
  receivedAt: string;
}

export function InquiryDetailsView({
  inquiry,
  receivedAt,
}: InquiryDetailsViewProps) {
  const t = useTranslations("inquiries");
  const { email, name, phone, company, message, consentText } = inquiry;
  return (
    <SectionCard title={t("section-sender")}>
      <dl className="grid gap-4 sm:grid-cols-2">
        {email === null ? (
          <Detail label={t("sender-erased")} isWide>
            {t("erased-note")}
          </Detail>
        ) : (
          <>
            <Detail label={t("field-message")} isWide>
              {message}
            </Detail>
            <Detail label={t("field-name")}>{name ?? t("not-given")}</Detail>
            <Detail label={t("field-email")}>
              <a
                href={`mailto:${email}`}
                className="underline underline-offset-4"
              >
                {email}
              </a>
            </Detail>
            <Detail label={t("field-phone")}>{phone ?? t("not-given")}</Detail>
            <Detail label={t("field-company")}>
              {company ?? t("not-given")}
            </Detail>
          </>
        )}
        <Detail label={t("col-created-at")}>{receivedAt}</Detail>
        <Detail label={t("col-form")}>{inquiry.formTitle}</Detail>
        {inquiry.result !== null && (
          <Detail label={t("field-result")}>
            {t(`result-${inquiry.result}`)}
          </Detail>
        )}
        {consentText !== null && (
          <Detail label={t("consent-given")} isWide>
            {consentText}
          </Detail>
        )}
      </dl>
    </SectionCard>
  );
}
