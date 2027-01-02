import type { CatalogClient, CatalogContext } from "./catalog-client";
import { readSettings } from "./settings";

// WHY: the settings also hold the lowest margin, so another module gets only the fields that
// everybody who sees the catalog may know.
export async function catalogDefaults(
  db: CatalogClient,
  context: CatalogContext,
): Promise<{ currency: string | null; taxRateId: string | null }> {
  const { currency, defaultTaxRateId } = await readSettings(db, context);
  return { currency, taxRateId: defaultTaxRateId };
}
