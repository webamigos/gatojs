import { listTaxRates } from "@/features/catalog/api";
import {
  countedContent,
  type CountableItem,
  type DraftContent,
} from "./draft-content";
import type { FoundVersion } from "./find-version";
import { priceItems, type PricedItem } from "./price-items";
import type { QuoteClient, QuoteContext } from "./quote-client";
import { asTyped, readItems, type SavedItem } from "./saved-items";

const NO_PRICE = "0";

function savedFacts({
  id: _id,
  net: _net,
  ...facts
}: SavedItem): CountableItem {
  return facts;
}

// WHY: a product or a tax rate archived since must not stop a new version. Its item stays, and
// the draft cannot be confirmed until a person changes it.
function copiedItem(
  saved: SavedItem,
  priced: PricedItem | null | undefined,
): CountableItem {
  const facts = savedFacts(saved);
  if (priced === undefined) {
    return facts;
  }
  if (priced === null) {
    return {
      ...facts,
      listPrice: null,
      priceListName: null,
      unitPrice: NO_PRICE,
    };
  }
  const { hasNeedlessPrice: _hasNeedlessPrice, unitPrice, ...today } = priced;
  return { ...today, unitPrice: unitPrice ?? saved.unitPrice };
}

export async function copiedContent(
  tx: QuoteClient,
  context: QuoteContext,
  { id, quote, introduction, terms, internalNote }: FoundVersion,
  validUntil: string,
): Promise<DraftContent> {
  const { companyId, currency } = quote;
  const saved = await readItems(tx, context, id);
  const rates = await listTaxRates(tx, context);
  const known = saved.filter(
    ({ variantId, taxRateId }) =>
      variantId !== null || rates.some((rate) => rate.id === taxRateId),
  );
  const priced = await priceItems(tx, context, {
    companyId,
    mayCompanyBeArchived: true,
    currency,
    items: known.map(asTyped),
  });
  const pricedOf = new Map(known.map((item, index) => [item, priced[index]]));
  return countedContent(
    tx,
    context,
    { currency, validUntil, introduction, terms, internalNote },
    saved.map((item) => copiedItem(item, pricedOf.get(item))),
  );
}
