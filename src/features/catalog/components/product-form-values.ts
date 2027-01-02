import type { ProductDetails } from "../contracts/catalog.types";
import { createProductSchema } from "../contracts/product.schemas";

export interface VariantFormValues {
  id?: string;
  code: string;
  name: string;
}

export interface ProductFormValues {
  name: string;
  description: string;
  unitId: string;
  taxRateId: string;
  variants: VariantFormValues[];
}

export interface ProductDefaults {
  unitId: string | null;
  taxRateId: string | null;
}

export const EMPTY_VARIANT: VariantFormValues = { code: "", name: "" };

export function newProductValues({
  unitId,
  taxRateId,
}: ProductDefaults): ProductFormValues {
  return {
    name: "",
    description: "",
    unitId: unitId ?? "",
    taxRateId: taxRateId ?? "",
    variants: [EMPTY_VARIANT],
  };
}

export function savedProductValues({
  name,
  description,
  unit,
  taxRate,
  variants,
}: ProductDetails): ProductFormValues {
  return {
    name,
    description: description ?? "",
    unitId: unit.id,
    taxRateId: taxRate.id,
    variants: variants
      .filter(({ isArchived }) => !isArchived)
      .map(({ id, code, name: variantName }) => ({
        id,
        code,
        name: variantName ?? "",
      })),
  };
}

// WHY: a zod path is a list such as ["variants", 1, "code"], and the form names the same field
// "variants.1.code".
export function wrongProductFields(values: ProductFormValues): string[] {
  const { error } = createProductSchema.safeParse(values);
  return [...new Set(error?.issues.map(({ path }) => path.join(".")))];
}
