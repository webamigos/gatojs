import { codeKey } from "../contracts/catalog-text";
import type { VariantValues } from "../contracts/product.schemas";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "./catalog-client";
import type { SavedVariant } from "./product-changes";

export const CODE_TAKEN = "catalog.code-taken";

export function assertCodesDiffer(variants: { code: string }[]): void {
  const keys = new Set(variants.map(({ code }) => codeKey(code)));
  if (keys.size !== variants.length) {
    throw refusal(CODE_TAKEN);
  }
}

interface VariantChange {
  productId: string;
  saved: SavedVariant[];
  variants: VariantValues[];
}

export async function saveVariants(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
  { productId, saved, variants }: VariantChange,
): Promise<void> {
  const savedKeys = new Map(saved.map(({ id, code }) => [id, codeKey(code)]));
  const rows = variants.map(({ id, code, name }, position) => ({
    id,
    values: { code, codeKey: codeKey(code), name, position },
  }));
  // WHY: two variants may swap their codes, so the old codes are given back before any is taken.
  // A key in lower case is never a real one.
  for (const { id, values } of rows) {
    if (id !== undefined && savedKeys.get(id) !== values.codeKey) {
      await tx.productVariant.updateMany({
        where: { id, organizationId, productId },
        data: { codeKey: `changing-${id}` },
      });
    }
  }
  for (const { id, values } of rows) {
    if (id !== undefined) {
      await tx.productVariant.updateMany({
        where: { id, organizationId, productId },
        data: values,
      });
    }
  }
  const added = rows.filter(({ id }) => id === undefined);
  if (added.length > 0) {
    await tx.productVariant.createMany({
      data: added.map(({ values }) => ({
        ...values,
        organizationId,
        productId,
      })),
    });
  }
}
