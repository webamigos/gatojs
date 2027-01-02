import { useLocale, useTranslations } from "next-intl";
import { formatDecimal, formatMoney } from "@/shared/lib/numbers";
import type { PriceStep } from "../contracts/price.types";

interface StepsListProps {
  steps: readonly PriceStep[];
  currency: string;
}

export function StepsList({ steps, currency }: StepsListProps) {
  const t = useTranslations("catalog");
  const locale = useLocale();
  if (steps.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("no-price")}</p>;
  }
  return (
    <ul className="text-sm">
      {steps.map(({ minQuantity, unitPrice }) => {
        const price = formatMoney(unitPrice, currency, locale);
        return (
          <li key={minQuantity}>
            {minQuantity === "0"
              ? price
              : t("price-from", {
                  quantity: formatDecimal(minQuantity, locale),
                  price,
                })}
          </li>
        );
      })}
    </ul>
  );
}
