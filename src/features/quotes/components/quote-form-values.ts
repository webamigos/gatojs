import type { BuyerKind } from "../contracts/buyer-kind";
import {
  catalogItemSchema,
  quoteHeaderSchema,
  typedItemSchema,
  type QuoteItemInput,
} from "../contracts/quote.schemas";
import type {
  FormChoices,
  NewCustomer,
  PreviewItem,
  QuoteDetails,
} from "../contracts/quote.types";

export interface ItemFormValues {
  kind: "catalog" | "typed";
  variantId: string | null;
  variantName: string;
  code: string;
  name: string;
  description: string;
  unitName: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRateId: string | null;
}

export interface QuoteFormValues {
  buyerKind: BuyerKind;
  companyId: string | null;
  personId: string | null;
  ownerId: string | null;
  currency: string | null;
  validUntil: string;
  introduction: string;
  terms: string;
  internalNote: string;
  items: ItemFormValues[];
}

export type KnownItem = PreviewItem | null | undefined;

const EMPTY_ITEM: ItemFormValues = {
  kind: "catalog",
  variantId: null,
  variantName: "",
  code: "",
  name: "",
  description: "",
  unitName: "",
  quantity: "1",
  unitPrice: "",
  discountPercent: "0",
  taxRateId: null,
};

export function newItem(
  kind: ItemFormValues["kind"],
  taxRateId: string | null,
): ItemFormValues {
  return { ...EMPTY_ITEM, kind, taxRateId };
}

export function newQuoteValues(
  { ownerId, currency, validUntil }: FormChoices,
  customer: NewCustomer | null = null,
): QuoteFormValues {
  const isPrivate = customer !== null && customer.company === null;
  return {
    buyerKind: isPrivate ? "person" : "company",
    companyId: customer?.company?.id ?? null,
    personId: customer?.person?.id ?? null,
    ownerId,
    currency,
    validUntil,
    introduction: "",
    terms: "",
    internalNote: "",
    items: [EMPTY_ITEM],
  };
}

export function savedQuoteValues({
  company,
  person,
  owner,
  currency,
  current,
}: QuoteDetails): QuoteFormValues {
  return {
    buyerKind: company === null ? "person" : "company",
    companyId: company?.id ?? null,
    personId: person?.id ?? null,
    ownerId: owner?.id ?? null,
    currency,
    validUntil: current.validUntil,
    introduction: current.introduction ?? "",
    terms: current.terms ?? "",
    internalNote: current.internalNote ?? "",
    items: current.items.map((item) => ({
      kind: item.variantId === null ? "typed" : "catalog",
      variantId: item.variantId,
      variantName: item.name,
      code: item.code ?? "",
      name: item.name,
      description: item.description ?? "",
      unitName: item.unitName,
      quantity: item.quantity,
      unitPrice:
        item.listPrice === null && item.isAvailable ? item.unitPrice : "",
      discountPercent: item.discountPercent,
      taxRateId: item.taxRateId,
    })),
  };
}

function itemDraft(item: ItemFormValues, known: KnownItem) {
  const { quantity, discountPercent, unitPrice } = item;
  if (item.kind === "typed") {
    const { code, name, description, unitName, taxRateId } = item;
    return {
      variantId: null,
      code,
      name,
      description,
      unitName,
      quantity,
      unitPrice,
      discountPercent,
      taxRateId,
    };
  }
  // WHY: the server refuses a typed price for a product that has a price on a list.
  const isPriceNeeded = unitPrice !== "" && !known?.listPrice;
  return {
    variantId: item.variantId,
    quantity,
    discountPercent,
    ...(isPriceNeeded && { unitPrice }),
  };
}

function hasTooManyDigits(quantity: string, digits: number): boolean {
  const [, fraction = ""] = quantity.split(".");
  return fraction.length > digits;
}

export function wrongItemFields(
  item: ItemFormValues,
  known: KnownItem,
): string[] {
  const schema = item.kind === "typed" ? typedItemSchema : catalogItemSchema;
  const { error } = schema.safeParse(itemDraft(item, known));
  const fields = (error?.issues ?? []).map(({ path }) => String(path[0]));
  const isQuantityTooExact =
    known && hasTooManyDigits(item.quantity, known.quantityDigits);
  return isQuantityTooExact ? [...fields, "quantity"] : fields;
}

export function readItem(
  item: ItemFormValues,
  known: KnownItem,
): QuoteItemInput | null {
  if (wrongItemFields(item, known).length > 0) {
    return null;
  }
  const schema = item.kind === "typed" ? typedItemSchema : catalogItemSchema;
  return schema.parse(itemDraft(item, known));
}

export function isPriceMissing(
  { kind, unitPrice }: ItemFormValues,
  known: KnownItem,
): boolean {
  return (
    kind === "catalog" &&
    unitPrice === "" &&
    Boolean(known) &&
    known?.listPrice === null
  );
}

export function wrongQuoteFields(
  { items, buyerKind, ...header }: QuoteFormValues,
  known: readonly KnownItem[],
): Set<string> {
  const { error } = quoteHeaderSchema.safeParse(header);
  const customer = buyerKind === "company" ? "companyId" : "personId";
  return new Set([
    ...(header[customer] === null ? [customer] : []),
    ...(error?.issues ?? []).map(({ path }) => String(path[0])),
    ...items.flatMap((item, index) =>
      [
        ...wrongItemFields(item, known[index]),
        ...(known[index] === null ? ["variantId"] : []),
        ...(isPriceMissing(item, known[index]) ? ["unitPrice"] : []),
      ].map((field) => `items.${index}.${field}`),
    ),
  ]);
}
