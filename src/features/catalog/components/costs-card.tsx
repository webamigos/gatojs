import { useLocale, useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link } from "@/i18n/routing";
import { formatMoney, formatPercent } from "@/shared/lib/numbers";
import type { ProductCosts } from "../contracts/cost.types";
import { CostsForm } from "./costs-form";
import { SectionCard } from "./section-card";
import { useMarginHint } from "./use-margin-hint";

interface CostsCardProps {
  costs: ProductCosts;
  canEdit: boolean;
}

function CurrencyNeeded() {
  const t = useTranslations("catalog");
  const te = useTranslations("catalog.errors");
  return (
    <div className="space-y-4">
      <p className="text-sm">{te("cost-currency-needed")}</p>
      <Link href="/catalog/settings" className={buttonVariants()}>
        {t("settings-open")}
      </Link>
    </div>
  );
}

function CostsView({
  costs: { variants, minMarginPercent, defaultMinMarginPercent },
  currency,
}: {
  costs: ProductCosts;
  currency: string;
}) {
  const t = useTranslations("catalog");
  const locale = useLocale();
  const hint = useMarginHint(defaultMinMarginPercent);
  return (
    <dl className="space-y-3 text-sm">
      {variants.map(({ variantId, code, name, cost }) => (
        <div
          key={variantId}
          className="flex flex-wrap items-start justify-between gap-2"
        >
          <dt className="wrap-anywhere text-muted-foreground">
            {name === null ? code : `${name} · ${code}`}
          </dt>
          <dd>
            {cost === null ? t("no-cost") : formatMoney(cost, currency, locale)}
          </dd>
        </div>
      ))}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <dt className="text-muted-foreground">{t("field-product-margin")}</dt>
        <dd>
          {minMarginPercent === null
            ? hint
            : formatPercent(minMarginPercent, locale)}
        </dd>
      </div>
    </dl>
  );
}

function CostsContent({ costs, canEdit }: CostsCardProps) {
  const { currency } = costs;
  if (currency === null) {
    return <CurrencyNeeded />;
  }
  return canEdit ? (
    <CostsForm costs={costs} currency={currency} />
  ) : (
    <CostsView costs={costs} currency={currency} />
  );
}

export function CostsCard(props: CostsCardProps) {
  const t = useTranslations("catalog");
  return (
    <SectionCard title={t("section-costs")}>
      <CostsContent {...props} />
    </SectionCard>
  );
}
