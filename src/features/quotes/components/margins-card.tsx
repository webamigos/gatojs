import { useLocale, useTranslations } from "next-intl";
import type { MarginFacts } from "@/features/catalog/api";
import { formatMoney, formatPercent } from "@/shared/lib/numbers";
import type { QuoteItemView } from "../contracts/quote.types";
import { SectionCard } from "./section-card";

interface MarginsCardProps {
  items: readonly Pick<QuoteItemView, "id" | "name">[];
  margins: ReadonlyMap<string, MarginFacts | null>;
  currency: string;
}

export function MarginsCard({ items, margins, currency }: MarginsCardProps) {
  const t = useTranslations("quotes");
  const locale = useLocale();

  function marginText(id: string): string {
    const facts = margins.get(id);
    if (!facts) {
      return t("margin-no-cost");
    }
    const { cost, marginPercent, minMarginPercent } = facts;
    return t("margin-of-item", {
      cost: formatMoney(cost, currency, locale),
      margin:
        marginPercent === null
          ? t("not-given")
          : formatPercent(marginPercent, locale),
      minimum: formatPercent(minMarginPercent, locale),
    });
  }

  return (
    <SectionCard title={t("section-margins")}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("margins-hint")}</p>
        <dl className="space-y-3">
          {items.map(({ id, name }) => (
            <div key={id} className="space-y-1">
              <dt className="font-medium wrap-anywhere">{name}</dt>
              <dd className="text-sm text-muted-foreground tabular-nums">
                {marginText(id)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </SectionCard>
  );
}
