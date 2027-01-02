import type { useTranslations } from "next-intl";
import { formatMoney } from "@/shared/lib/numbers";
import type { QuoteItemView } from "../contracts/quote.types";

export function itemNotes(
  t: ReturnType<typeof useTranslations<"quotes">>,
  { isAvailable, before }: Pick<QuoteItemView, "isAvailable" | "before">,
  { currency, locale }: { currency: string; locale: string },
): string[] {
  const notes = isAvailable ? [] : [t("item-not-available")];
  if (before === null) {
    return notes;
  }
  const { versionNumber: version, name, unitPrice, taxRateName } = before;
  return [
    ...notes,
    ...(unitPrice === null
      ? []
      : [
          t("item-price-before", {
            version,
            price: formatMoney(unitPrice, currency, locale),
          }),
        ]),
    ...(name === null ? [] : [t("item-name-before", { version, name })]),
    ...(taxRateName === null
      ? []
      : [t("item-tax-before", { version, rate: taxRateName })]),
  ];
}
