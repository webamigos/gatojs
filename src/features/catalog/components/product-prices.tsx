import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import type { ProductPriceList } from "../contracts/price.types";
import { SectionCard } from "./section-card";
import { StepsList } from "./steps-list";

export function ProductPrices({
  lists,
}: {
  lists: readonly ProductPriceList[];
}) {
  const t = useTranslations("catalog");
  return (
    <SectionCard title={t("section-prices")}>
      {lists.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("product-prices-empty")}
        </p>
      ) : (
        <ul className="divide-y" aria-label={t("section-prices")}>
          {lists.map(({ priceListId, priceListName, currency, variants }) => (
            <li key={priceListId} className="space-y-2 py-3">
              <Link
                href={`/catalog/price-lists/${priceListId}`}
                className="font-medium wrap-anywhere underline-offset-4 hover:underline"
              >
                {priceListName}
              </Link>
              {variants.map(({ code, name, steps }) => (
                <div
                  key={code}
                  className="flex flex-wrap items-start justify-between gap-2"
                >
                  <p className="text-sm wrap-anywhere text-muted-foreground">
                    {name === null ? code : `${name} · ${code}`}
                  </p>
                  <StepsList steps={steps} currency={currency} />
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
