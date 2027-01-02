import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type {
  CustomerQuote,
  ShownQuote,
} from "../contracts/customer-quote.types";
import { ItemView } from "./item-view";
import { SectionCard } from "./section-card";
import { TotalsList } from "./totals-list";

function StateNotice({ quote }: { quote: ShownQuote }) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const { state, validUntil, answeredOn } = quote;
  const texts = {
    open: t("customer-open", { date: formatCalendarDay(validUntil, locale) }),
    expired: t("customer-expired", {
      date: formatCalendarDay(validUntil, locale),
    }),
    accepted:
      answeredOn === null
        ? t("customer-accepted")
        : t("customer-accepted-on", {
            date: formatCalendarDay(answeredOn, locale),
          }),
    rejected: t("customer-rejected"),
  };
  return (
    <p
      role="status"
      className="rounded-lg border bg-muted p-4 text-sm font-medium"
    >
      {texts[state]}
    </p>
  );
}

function Buyer({ buyer }: { buyer: ShownQuote["buyer"] }) {
  const { name, identifierValue, street, postalCode, city, country, person } =
    buyer;
  const countries = new Intl.DisplayNames([useLocale()], { type: "region" });
  const place = [postalCode, city].filter(Boolean).join(" ");
  const lines = [
    street,
    place,
    country && countries.of(country),
    identifierValue,
    person?.name,
  ].filter(Boolean);
  return (
    <address className="space-y-1 text-sm wrap-anywhere not-italic">
      <p className="text-base font-medium">{name}</p>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </address>
  );
}

function OpenQuote({
  quote,
  answerForm,
}: {
  quote: ShownQuote;
  answerForm: ReactNode;
}) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const { number, versionNumber, sentOn, currency, introduction, terms } =
    quote;
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="wrap-anywhere text-muted-foreground">
          {quote.organizationName}
        </p>
        <h1 className="text-2xl font-semibold text-balance wrap-anywhere">
          {t("quote-title", { number })}
        </h1>
        <p className="text-sm text-muted-foreground">
          {sentOn === null
            ? t("customer-version", { version: versionNumber })
            : t("customer-version-sent", {
                version: versionNumber,
                date: formatCalendarDay(sentOn, locale),
              })}
        </p>
      </header>
      <StateNotice quote={quote} />
      <SectionCard title={t("customer-for")}>
        <Buyer buyer={quote.buyer} />
      </SectionCard>
      {introduction !== null && (
        <p className="wrap-anywhere whitespace-pre-line">{introduction}</p>
      )}
      <SectionCard title={t("section-items")}>
        <ol className="divide-y">
          {quote.items.map((item, index) => (
            <ItemView key={index} item={item} currency={currency} />
          ))}
        </ol>
        <div className="mt-4 space-y-1 text-sm text-muted-foreground">
          <p>{t("customer-items-net")}</p>
          {quote.buyer.kind === "person" && (
            <p>{t("customer-items-rounding")}</p>
          )}
        </div>
      </SectionCard>
      <SectionCard title={t("section-totals")}>
        <TotalsList totals={quote} currency={currency} />
      </SectionCard>
      {terms !== null && (
        <SectionCard title={t("field-terms")}>
          <p className="wrap-anywhere whitespace-pre-line">{terms}</p>
        </SectionCard>
      )}
      {quote.state === "open" && answerForm}
    </div>
  );
}

interface CustomerQuoteViewProps {
  quote: CustomerQuote;
  answerForm?: ReactNode;
}

export function CustomerQuoteView({
  quote,
  answerForm,
}: CustomerQuoteViewProps) {
  const t = useTranslations("quotes");
  if (quote.state === "outdated") {
    return (
      <h1 className="text-lg font-medium text-balance">
        {t("customer-outdated")}
      </h1>
    );
  }
  return <OpenQuote quote={quote} answerForm={answerForm} />;
}
