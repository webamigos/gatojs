import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { optionalDecimalSchema } from "@/shared/lib/numbers/decimal-schemas";
import { MAX_VARIANTS } from "./product.schemas";
import { marginPercentSchema } from "./settings.schemas";

export const costSchema = optionalDecimalSchema({
  integerDigits: 15,
  fractionDigits: 4,
}).nullable();

export const setCostsSchema = z.object({
  productId: idSchema,
  version: recordVersionSchema.nullable(),
  minMarginPercent: marginPercentSchema,
  variants: z
    .array(z.object({ variantId: idSchema, cost: costSchema }))
    .max(MAX_VARIANTS)
    .refine(
      (variants) =>
        new Set(variants.map(({ variantId }) => variantId)).size ===
        variants.length,
    ),
});

export type SetCostsInput = z.input<typeof setCostsSchema>;
export type CostValues = Omit<z.output<typeof setCostsSchema>, "version">;
