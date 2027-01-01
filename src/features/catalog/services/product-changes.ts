import type {
  ProductValues,
  VariantValues,
} from "../contracts/product.schemas";

export interface SavedVariant {
  id: string;
  code: string;
  name: string | null;
}

export interface SavedProduct {
  name: string;
  description: string | null;
  unitId: string;
  taxRateId: string;
  variants: SavedVariant[];
}

const PLAIN_FIELDS = ["name", "description", "unitId", "taxRateId"] as const;

export type ProductField = (typeof PLAIN_FIELDS)[number] | "variants";

// WHY: codes are unique in an organization, so another order always shows as another code.
function areVariantsChanged(
  saved: SavedVariant[],
  typed: VariantValues[],
): boolean {
  return (
    saved.length !== typed.length ||
    saved.some(
      ({ code, name }, index) =>
        code !== typed[index].code || name !== typed[index].name,
    )
  );
}

export function changedProductFields(
  saved: SavedProduct,
  typed: ProductValues,
): ProductField[] {
  const changed: ProductField[] = PLAIN_FIELDS.filter(
    (field) => saved[field] !== typed[field],
  );
  return areVariantsChanged(saved.variants, typed.variants)
    ? [...changed, "variants"]
    : changed;
}

export function hasSameVariants(
  saved: SavedVariant[],
  typed: VariantValues[],
): boolean {
  const typedIds = typed.flatMap(({ id }) => (id === undefined ? [] : [id]));
  const savedIds = new Set(saved.map(({ id }) => id));
  return (
    typedIds.length === savedIds.size &&
    new Set(typedIds).size === typedIds.length &&
    typedIds.every((id) => savedIds.has(id))
  );
}
