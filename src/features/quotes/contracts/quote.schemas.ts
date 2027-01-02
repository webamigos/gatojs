import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { decimalSchema } from "@/shared/lib/numbers/decimal-schemas";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { optionalText, requiredText } from "./quote-text";

export const MAX_ITEMS = 200;
const LONG_TEXT_MAX = 5000;
const ITEM_NAME_MAX = 300;
const ITEM_DESCRIPTION_MAX = 2000;
const SHORT_TEXT_MAX = 100;

const CURRENCIES: ReadonlySet<string> = new Set(
  Intl.supportedValuesOf("currency"),
);

export const currencySchema = z
  .string()
  .refine((currency) => CURRENCIES.has(currency));

export const quantitySchema = decimalSchema({
  integerDigits: 9,
  fractionDigits: 3,
  min: "0.001",
});

export const priceSchema = decimalSchema({
  integerDigits: 15,
  fractionDigits: 4,
});

export const discountSchema = decimalSchema({
  integerDigits: 3,
  fractionDigits: 2,
  max: "100",
});

// WHY: strict, so a total or a net that a browser sends is refused and not silently ignored.
export const catalogItemSchema = z.strictObject({
  variantId: idSchema,
  quantity: quantitySchema,
  discountPercent: discountSchema,
  unitPrice: priceSchema.optional(),
});

export const typedItemSchema = z.strictObject({
  variantId: z.null(),
  code: optionalText(SHORT_TEXT_MAX),
  name: requiredText(ITEM_NAME_MAX),
  description: optionalText(ITEM_DESCRIPTION_MAX),
  unitName: requiredText(SHORT_TEXT_MAX),
  quantity: quantitySchema,
  unitPrice: priceSchema,
  discountPercent: discountSchema,
  taxRateId: idSchema,
});

const quoteItemSchema = z.union([catalogItemSchema, typedItemSchema]);

const itemsSchema = z.array(quoteItemSchema).min(1).max(MAX_ITEMS);

export const quoteHeaderSchema = z.strictObject({
  companyId: idSchema.nullable(),
  personId: idSchema.nullable(),
  ownerId: idSchema.nullable(),
  currency: currencySchema,
  validUntil: calendarDaySchema,
  introduction: optionalText(LONG_TEXT_MAX),
  terms: optionalText(LONG_TEXT_MAX),
  internalNote: optionalText(LONG_TEXT_MAX),
});

const quoteFields = { ...quoteHeaderSchema.shape, items: itemsSchema };

interface Customer {
  companyId: string | null;
  personId: string | null;
}

// WHY: without a company the person is the customer, so one of them must be chosen.
function hasCustomer({ companyId, personId }: Customer): boolean {
  return companyId !== null || personId !== null;
}

export const createQuoteSchema = z
  .strictObject(quoteFields)
  .refine(hasCustomer);

export const updateDraftSchema = z
  .strictObject({
    versionId: idSchema,
    version: recordVersionSchema,
    ...quoteFields,
  })
  .refine(hasCustomer);

export const previewTotalsSchema = z.strictObject({
  companyId: idSchema.nullable(),
  currency: currencySchema,
  items: itemsSchema,
});

export type QuoteItemInput = z.output<typeof quoteItemSchema>;
export type QuoteInput = z.input<typeof createQuoteSchema>;
export type QuoteValues = z.output<typeof createQuoteSchema>;
export type PreviewTotalsInput = z.input<typeof previewTotalsSchema>;
