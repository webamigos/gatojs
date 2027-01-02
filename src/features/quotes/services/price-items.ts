import {
  priceFor,
  productFactsFor,
  requireTaxRate,
  type FoundPrice,
  type ProductFacts,
} from "@/features/catalog/api";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { QuoteItemInput } from "../contracts/quote.schemas";
import type { QuoteClient, QuoteContext } from "./quote-client";

const TYPED_QUANTITY_DIGITS = 3;

type CatalogItem = Extract<QuoteItemInput, { variantId: string }>;
type TypedItem = Extract<QuoteItemInput, { variantId: null }>;

export interface PricedItem {
  variantId: string | null;
  code: string | null;
  name: string;
  description: string | null;
  unitName: string;
  quantityDigits: number;
  quantity: string;
  listPrice: string | null;
  priceListName: string | null;
  unitPrice: string | null;
  hasNeedlessPrice: boolean;
  discountPercent: string;
  taxRateId: string;
  taxRateName: string;
  taxPercent: string;
}

export interface ItemsToPrice {
  companyId: string | null;
  mayCompanyBeArchived: boolean;
  currency: string;
  items: readonly QuoteItemInput[];
}

function isCatalogItem(item: QuoteItemInput): item is CatalogItem {
  return item.variantId !== null;
}

function catalogItem(
  { variantId, quantity, discountPercent, unitPrice }: CatalogItem,
  facts: ProductFacts | undefined,
  price: FoundPrice | undefined,
): PricedItem | null {
  if (
    facts === undefined ||
    price === undefined ||
    price.status === "not-found"
  ) {
    return null;
  }
  const isPriced = price.status === "priced";
  return {
    ...facts,
    description: facts.description === "" ? null : facts.description,
    variantId,
    quantity,
    discountPercent,
    listPrice: isPriced ? price.unitPrice : null,
    priceListName: isPriced ? price.priceListName : null,
    unitPrice: isPriced ? price.unitPrice : (unitPrice ?? null),
    hasNeedlessPrice: isPriced && unitPrice !== undefined,
  };
}

async function typedItem(
  db: QuoteClient,
  context: QuoteContext,
  item: TypedItem,
): Promise<PricedItem> {
  const rate = await requireTaxRate(db, context, item.taxRateId);
  return {
    ...item,
    quantityDigits: TYPED_QUANTITY_DIGITS,
    listPrice: null,
    priceListName: null,
    hasNeedlessPrice: false,
    taxRateName: rate.name,
    taxPercent: rate.percent,
  };
}

export async function priceItems(
  db: QuoteClient,
  context: QuoteContext,
  { companyId, mayCompanyBeArchived, currency, items }: ItemsToPrice,
): Promise<(PricedItem | null)[]> {
  const lines = items.filter(isCatalogItem);
  const facts = await productFactsFor(
    db,
    context,
    lines.map(({ variantId }) => variantId),
  );
  const prices = await priceFor(db, context, {
    companyId,
    mayCompanyBeArchived,
    currency,
    day: calendarDayInTimeZone(new Date(), context.timezone),
    lines,
  });
  const priceOf = new Map(lines.map((line, index) => [line, prices[index]]));
  const priced: (PricedItem | null)[] = [];
  for (const item of items) {
    priced.push(
      isCatalogItem(item)
        ? catalogItem(item, facts.get(item.variantId), priceOf.get(item))
        : await typedItem(db, context, item),
    );
  }
  return priced;
}
