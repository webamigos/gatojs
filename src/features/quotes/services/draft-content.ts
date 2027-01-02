import { dayToDateColumn } from "@/shared/lib/timezone";
import type { QuoteValues } from "../contracts/quote.schemas";
import { priceItems, type PricedItem } from "./price-items";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";
import { CALCULATION, countItems } from "./quote-totals";

type DraftValues = Pick<
  QuoteValues,
  | "companyId"
  | "currency"
  | "items"
  | "validUntil"
  | "introduction"
  | "terms"
  | "internalNote"
>;

type CountableItem = Omit<PricedItem, "hasNeedlessPrice"> & {
  unitPrice: string;
};

function requirePriced(item: PricedItem | null): CountableItem {
  if (item === null) {
    throw refusal("catalog.variant-not-found");
  }
  const { hasNeedlessPrice, unitPrice, ...facts } = item;
  if (hasNeedlessPrice) {
    throw refusal("core.invalid-input");
  }
  if (unitPrice === null) {
    throw refusal("quotes.price-missing");
  }
  return { ...facts, unitPrice };
}

export async function draftContent(
  tx: QuoteClient,
  context: QuoteContext,
  {
    companyId,
    currency,
    items,
    validUntil,
    introduction,
    terms,
    internalNote,
  }: DraftValues,
  { mayCompanyBeArchived }: { mayCompanyBeArchived: boolean },
) {
  const priced = await priceItems(tx, context, {
    companyId,
    mayCompanyBeArchived,
    currency,
    items,
  });
  const countable = priced.map(requirePriced);
  const { items: nets, net, tax, gross } = countItems(countable, currency);
  return {
    version: {
      validUntil: dayToDateColumn(validUntil),
      introduction,
      terms,
      internalNote,
      net,
      tax,
      gross,
      calculation: CALCULATION,
    },
    items: countable.map((item, position) => ({
      ...item,
      organizationId: context.organizationId,
      position,
      net: nets[position],
    })),
  };
}
