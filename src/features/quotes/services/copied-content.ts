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



// WHY: a product or a tax rate archived since must not stop a new version. Its item stays, and
// the draft cannot be confirmed until a person changes it.


export async function copiedContent(
  tx: QuoteClient,
  context: QuoteContext,
  { id, quote, introduction, terms, internalNote }: FoundVersion,
  validUntil: string,
): Promise<DraftContent> {
  throw new Error("not implemented");
}
