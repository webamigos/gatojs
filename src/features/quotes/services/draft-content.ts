import { dayToDateColumn } from "@/shared/lib/timezone";
import type { QuoteValues } from "../contracts/quote.schemas";
import { reasonsToApprove } from "./approval-reasons";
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

export type CountableItem = Omit<PricedItem, "hasNeedlessPrice"> & {
  unitPrice: string;
};

export interface DraftRules {
  mayCompanyBeArchived: boolean;
  isPriceOfListTaken?: boolean;
}

function requirePriced(
  item: PricedItem | null,
  { isPriceOfListTaken = false }: DraftRules,
): CountableItem {
  if (item === null) {
    throw refusal("catalog.variant-not-found");
  }
  const { hasNeedlessPrice, unitPrice, ...facts } = item;
  if (hasNeedlessPrice && !isPriceOfListTaken) {
    throw refusal("core.invalid-input");
  }
  if (unitPrice === null) {
    throw refusal("quotes.price-missing");
  }
  return { ...facts, unitPrice };
}

export async function countedContent(
  tx: QuoteClient,
  context: QuoteContext,
  {
    currency,
    validUntil,
    introduction,
    terms,
    internalNote,
  }: Omit<DraftValues, "companyId" | "items">,
  countable: readonly CountableItem[],
) {
  const { items: nets, net, tax, gross } = countItems(countable, currency);
  const counted = countable.map((item, index) => ({
    ...item,
    net: nets[index],
  }));
  return {
    version: {
      approvalReasons: await reasonsToApprove(tx, context, currency, counted),
      validUntil: dayToDateColumn(validUntil),
      introduction,
      terms,
      internalNote,
      net,
      tax,
      gross,
      calculation: CALCULATION,
    },
    items: counted.map((item, position) => ({
      ...item,
      organizationId: context.organizationId,
      position,
    })),
  };
}

export type DraftContent = Awaited<ReturnType<typeof countedContent>>;

export async function draftContent(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, items, ...values }: DraftValues,
  rules: DraftRules,
): Promise<DraftContent> {
  const priced = await priceItems(tx, context, {
    companyId,
    mayCompanyBeArchived: rules.mayCompanyBeArchived,
    currency: values.currency,
    items,
  });
  return countedContent(
    tx,
    context,
    values,
    priced.map((item) => requirePriced(item, rules)),
  );
}
