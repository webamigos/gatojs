import type { NamedRateTotal } from "../contracts/quote.types";
import { countItems, type CountedItem } from "./quote-totals";

interface NamedItem extends CountedItem {
  taxRateName: string;
}

export function namedTotals(items: readonly NamedItem[], currency: string) {
  const names = new Map(
    items.map(({ taxRateId, taxRateName }) => [taxRateId, taxRateName]),
  );
  const { rates, ...totals } = countItems(items, currency);
  return {
    ...totals,
    rates: rates.map((rate): NamedRateTotal => ({
      ...rate,
      taxRateName: names.get(rate.taxRateId) ?? "",
    })),
  };
}
