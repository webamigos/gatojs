import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import {
  formatDecimal,
  formatMoney,
  formatPercent,
} from "@/shared/lib/numbers";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { QuoteDetails, QuoteItemView } from "../contracts/quote.types";
import { SectionCard } from "./section-card";
import { TotalsList } from "./totals-list";

function ItemView({
  item,
  currency,
}: {
  item: QuoteItemView;
  currency: string;
}) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const { quantity, unitName, unitPrice, discountPercent } = item;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <p className="font-medium wrap-anywhere">{item.name}</p>
        {item.code && (
          <p className="text-sm wrap-anywhere text-muted-foreground">
            {item.code}
          </p>
        )}
        {item.description && (
          <p className="text-sm wrap-anywhere whitespace-pre-line text-muted-foreground">
            {item.description}
          </p>
        )}
      </div>
      <div className="space-y-1 text-sm sm:text-right">
        <p className="text-base font-medium tabular-nums">
          {formatMoney(item.net, currency, locale)}
        </p>
        <p className="wrap-anywhere text-muted-foreground tabular-nums">
          {t("item-count", {
            quantity: formatDecimal(quantity, locale),
            unit: unitName,
            price: formatMoney(unitPrice, currency, locale),
          })}
        </p>
        {discountPercent !== "0" && (
          <p className="text-muted-foreground">
            {t("item-discount", {
              percent: formatPercent(discountPercent, locale),
            })}
          </p>
        )}
        <p className="text-muted-foreground">
          {t("item-tax", { rate: item.taxRateName })}
        </p>
        {item.priceListName && (
          <p className="wrap-anywhere text-muted-foreground">
            {t("item-price-list", { name: item.priceListName })}
          </p>
        )}
      </div>
    </li>
  );
}

function ContactLink({ href, name }: { href: string; name: string }) {
  return (
    <Link href={href} className="underline underline-offset-4">
      {name}
    </Link>
  );
}

export function QuoteDetailsView({ quote }: { quote: QuoteDetails }) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const { company, person, owner, currency, current } = quote;
  const facts = [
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
      value: person?.name ? (
        <ContactLink
          href={`/contacts/people/${person.id}`}
          name={person.name}
        />
      ) : (
        t("not-given")
      ),
    },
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
      </SectionCard>
      <SectionCard title={t("section-items")}>
        <ol className="divide-y">
          {current.items.map((item) => (
            <ItemView key={item.id} item={item} currency={currency} />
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
