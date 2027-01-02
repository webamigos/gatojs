import { useLocale, useTranslations } from "next-intl";
import {
  formatDecimal,
  formatMoney,
  formatPercent,
} from "@/shared/lib/numbers";
import type { CustomerItem } from "../contracts/customer-quote.types";

export function ItemView({
  item,
  currency,
  notes = [],
}: {
  item: Omit<CustomerItem, "gross"> & {
    gross?: string | null;
    priceListName?: string | null;
  };
  currency: string;
  notes?: readonly string[];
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
        {notes.map((note) => (
          <p key={note} className="text-sm wrap-anywhere">
            {note}
          </p>
        ))}
      </div>
      <div className="space-y-1 text-sm sm:text-right">
        <p className="text-base font-medium tabular-nums">
          {formatMoney(item.net, currency, locale)}
        </p>
        {item.gross && (
          <p className="tabular-nums">
            {t("customer-item-gross", {
              amount: formatMoney(item.gross, currency, locale),
            })}
          </p>
        )}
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
