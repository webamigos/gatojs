import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { CatalogClient, CatalogContext } from "./catalog-client";

export async function isUnitUsed(
  db: CatalogClient,
  { organizationId }: CatalogContext,
  unitId: string,
): Promise<boolean> {
  const products = await db.product.count({
    where: { organizationId, unitId, archivedAt: anyArchiveState },
  });
  return products > 0;
}
