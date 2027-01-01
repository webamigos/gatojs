import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { decimalSchema } from "@/shared/lib/numbers/decimal-schemas";
import { requiredText } from "./catalog-text";

export const MAX_QUANTITY_DIGITS = 3;
export const UNIT_NAME_MAX = 20;
export const TAX_RATE_NAME_MAX = 40;

export const saveUnitSchema = z.object({
  id: idSchema.optional(),
  name: requiredText(UNIT_NAME_MAX),
  quantityDigits: z.int().min(0).max(MAX_QUANTITY_DIGITS),
});

export const deleteUnitSchema = z.object({ id: idSchema });

const percentSchema = decimalSchema({
  integerDigits: 3,
  fractionDigits: 2,
  max: "100",
});

// WHY: a percent is a fact that older records refer to, so it is given once and never changed.
export const saveTaxRateSchema = z
  .object({
    id: idSchema.optional(),
    name: requiredText(TAX_RATE_NAME_MAX),
    percent: percentSchema.optional(),
  })
  .refine(({ id, percent }) => (id === undefined) === (percent !== undefined), {
    path: ["percent"],
  });

export type SaveUnitInput = z.input<typeof saveUnitSchema>;
export type SaveTaxRateInput = z.input<typeof saveTaxRateSchema>;
