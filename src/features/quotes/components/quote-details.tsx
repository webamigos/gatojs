import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { QuoteDetails } from "../contracts/quote.types";
import { itemNotes } from "./item-notes";
import { ItemView } from "./item-view";
import { SectionCard } from "./section-card";
import { TotalsList } from "./totals-list";

function ContactLink({ href, name }: { href: string; name: string }) {
  return (
    <Link href={href} className="underline underline-offset-4">
      {name}
    </Link>
  );
}

// WHY: a sent version shows the person it was sent to, also when the quote has another one now.
function PersonOfVersion({
  quote: { person, current },
  missing,
}: {
  quote: QuoteDetails;
  missing: string;
}) {
  const name = current.isSent ? current.sentTo : person?.name;
  if (!name) {
    return missing;
  }
  return person?.name === name ? (
    <ContactLink href={`/contacts/people/${person.id}`} name={name} />
  ) : (
    name
  );
}

export function QuoteDetailsView({ quote }: { quote: QuoteDetails }) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const { company, person, owner, currency, current } = quote;
  const customer =
    company === null
      ? [
          {
            label: t("field-buyer-kind"),
            value: (
              <PersonOfVersion
                quote={quote}
                missing={t(person ? "customer-erased" : "no-customer")}
              />
            ),
          },
        ]
      : [
          {
            label: t("field-company"),
            value: (
              <ContactLink
                href={`/contacts/companies/${company.id}`}
                name={company.name}
              />
            ),
          },
          {
            label: t("field-person"),
            value: <PersonOfVersion quote={quote} missing={t("not-given")} />,
          },
        ];
  const facts = [
    ...customer,
    {
      label: t("field-valid-until"),
      value: formatCalendarDay(current.validUntil, locale),
    },
    { label: t("field-owner"), value: owner?.name ?? t("not-given") },
  ];
  const texts = [
    { label: t("field-introduction"), value: current.introduction },
    { label: t("field-terms"), value: current.terms },
    { label: t("field-internal-note"), value: current.internalNote },
  ].filter(({ value }) => value !== null);

  return (
    <div className="space-y-6">
      <SectionCard title={t("section-quote")}>
        <dl className="grid gap-4 sm:grid-cols-2">
          {facts.map(({ label, value }) => (
            <div key={label} className="min-w-0 space-y-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        {current.hasLostPerson && (
          <p className="mt-4 text-sm">{t("person-lost")}</p>
        )}
      </SectionCard>
      <SectionCard title={t("section-items")}>
        <ol className="divide-y">
          {current.items.map((item) => (
            <ItemView
              key={item.id}
              item={item}
              currency={currency}
              notes={itemNotes(t, item, { currency, locale })}
            />
          ))}
        </ol>
      </SectionCard>
      <SectionCard title={t("section-totals")}>
        <TotalsList totals={current} currency={currency} />
      </SectionCard>
      {texts.length > 0 && (
        <SectionCard title={t("section-texts")}>
          <dl className="space-y-4">
            {texts.map(({ label, value }) => (
              <div key={label} className="space-y-1">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="wrap-anywhere whitespace-pre-line">{value}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      )}
    </div>
  );
}
