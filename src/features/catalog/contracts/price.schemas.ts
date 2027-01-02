import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { decimalSchema } from "@/shared/lib/numbers/decimal-schemas";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { requiredText } from "./catalog-text";
import { currencySchema } from "./settings.schemas";

const PRICE_LIST_NAME_MAX = 100;
const MAX_GROUPS = 100;
export const MAX_PRICES_AT_ONCE = 500;

export const quantitySchema = decimalSchema({
  integerDigits: 9,
  fractionDigits: 3,
});

export const unitPriceSchema = decimalSchema({
  integerDigits: 15,
  fractionDigits: 4,
});

const distinctIds = z
  .array(idSchema)
  .refine((ids) => new Set(ids).size === ids.length);

export const savePriceListSchema = z
  .object({
    id: idSchema.optional(),
    version: recordVersionSchema.optional(),
    name: requiredText(PRICE_LIST_NAME_MAX),
    currency: currencySchema,
    forEveryone: z.boolean(),
    groupIds: distinctIds.max(MAX_GROUPS),
    validFrom: calendarDaySchema.nullable(),
    validTo: calendarDaySchema.nullable(),
  })
  .refine(({ id, version }) => (id === undefined) === (version === undefined));

export const setPricesSchema = z
  .object({
    priceListId: idSchema,
    version: recordVersionSchema,
    variants: z
      .array(
        z.object({
          variantId: idSchema,
          steps: z.array(
            z.object({
              minQuantity: quantitySchema,
              unitPrice: unitPriceSchema,
            }),
          ),
        }),
      )
      .min(1)
      .refine(
        (variants) =>
          new Set(variants.map(({ variantId }) => variantId)).size ===
          variants.length,
      ),
  })
  .refine(
    ({ variants }) =>
      variants.length <= MAX_PRICES_AT_ONCE &&
      variants.flatMap(({ steps }) => steps).length <= MAX_PRICES_AT_ONCE,
  );

export const previewPriceSchema = z.object({
  companyId: idSchema.nullable(),
  currency: currencySchema,
  day: calendarDaySchema,
  variantId: idSchema,
  quantity: quantitySchema,
});

export type SavePriceListInput = z.input<typeof savePriceListSchema>;
export type PriceListValues = Omit<
  z.output<typeof savePriceListSchema>,
  "id" | "version"
>;
export type VariantSteps = z.output<typeof setPricesSchema>["variants"][number];
