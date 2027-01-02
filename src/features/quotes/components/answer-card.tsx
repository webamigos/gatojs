import { useLocale, useTranslations } from "next-intl";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { AnswerDetails } from "../contracts/answer.types";
import { SectionCard } from "./section-card";

export function AnswerCard({ answer }: { answer: AnswerDetails }) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const facts = [
    {
      label: t("record-answer-kind"),
      value: t(`record-${answer.answer}`),
    },
    {
      label: t("answer-day"),
      value: formatCalendarDay(answer.answeredOn, locale),
    },
    {
      label: t("answer-who"),
      value: [answer.name, answer.email].filter(Boolean).join("\n") || null,
    },
    { label: t("answer-recorded-by"), value: answer.recordedBy },
    { label: t("field-comment"), value: answer.comment },
    { label: t("answer-consent-text"), value: answer.consentText },
  ].filter(({ value }) => value !== null);
  return (
    <SectionCard title={t("section-customer-answer")}>
      <dl className="grid gap-4 sm:grid-cols-2">
        {facts.map(({ label, value }) => (
          <div key={label} className="min-w-0 space-y-1">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="wrap-anywhere whitespace-pre-line">{value}</dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}
