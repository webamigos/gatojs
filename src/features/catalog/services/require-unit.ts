import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "./catalog-client";

export async function requireUnit(
  db: CatalogClient,
  { organizationId }: CatalogContext,
  unitId: string,
): Promise<void> {
  const units = await db.catalogUnit.count({
    where: { id: unitId, organizationId },
  });
  if (units === 0) {
    throw refusal("catalog.unit-not-found");
  }
}
