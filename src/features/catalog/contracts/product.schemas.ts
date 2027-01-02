import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { optionalText, requiredText } from "./catalog-text";

export const PRODUCT_NAME_MAX = 200;
export const DESCRIPTION_MAX = 5000;
export const CODE_MAX = 60;
export const VARIANT_NAME_MAX = 100;
export const MAX_VARIANTS = 100;

// WHY: a variant without a name is the product itself, so next to another one it would be
// impossible to tell them apart.
function requireNames(
  variants: { name: string | null }[],
  context: z.RefinementCtx,
): void {
  if (variants.length === 1) {
    return;
  }
  variants.forEach(({ name }, index) => {
    if (name === null) {
      context.addIssue({ code: "custom", path: [index, "name"] });
    }
  });
}

const variantFields = {
  code: requiredText(CODE_MAX),
  name: optionalText(VARIANT_NAME_MAX),
};

const productFields = {
  name: requiredText(PRODUCT_NAME_MAX),
  description: optionalText(DESCRIPTION_MAX),
  unitId: idSchema,
  taxRateId: idSchema,
};

export const createProductSchema = z.object({
  ...productFields,
  variants: z
    .array(z.object(variantFields))
    .min(1)
    .max(MAX_VARIANTS)
    .superRefine(requireNames),
});

export const updateProductSchema = z.object({
  id: idSchema,
  version: recordVersionSchema,
  ...productFields,
  variants: z
    .array(z.object({ id: idSchema.optional(), ...variantFields }))
    .min(1)
    .max(MAX_VARIANTS)
    .superRefine(requireNames),
});

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type ProductValues = Omit<
  z.output<typeof updateProductSchema>,
  "id" | "version"
>;
export type VariantValues = ProductValues["variants"][number];
