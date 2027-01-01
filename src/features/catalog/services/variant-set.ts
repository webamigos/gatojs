import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "./catalog-client";

// WHY: the new version of the product makes two changes of its variants wait for each other, and
// a form opened before this change is refused.
async function activeVariantsOfProduct(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
  variantId: string,
): Promise<{ name: string | null }[]> {
  const variant = await tx.productVariant.findFirstOrThrow({
    where: { id: variantId, organizationId, archivedAt: anyArchiveState },
    select: { productId: true },
  });
  const { productId } = variant;
  const { count } = await tx.product.updateMany({
    where: { id: productId, organizationId, archivedAt: null },
    data: { updatedAt: new Date() },
  });
  if (count === 0) {
    throw refusal("core.record-not-found");
  }
  return tx.productVariant.findMany({
    where: { productId, organizationId, archivedAt: null },
    select: { name: true },
  });
}

export async function assertVariantLeft(
  tx: CatalogClient,
  context: CatalogContext,
  archivedVariantId: string,
): Promise<void> {
  const left = await activeVariantsOfProduct(tx, context, archivedVariantId);
  if (left.length === 0) {
    throw refusal("catalog.last-variant");
  }
}

export async function assertVariantsNamed(
  tx: CatalogClient,
  context: CatalogContext,
  restoredVariantId: string,
): Promise<void> {
  const active = await activeVariantsOfProduct(tx, context, restoredVariantId);
  if (active.length > 1 && active.some(({ name }) => name === null)) {
    throw refusal("catalog.variant-unnamed");
  }
}
