import type { TaxRateView } from "../contracts/catalog.types";
import type { CatalogClient, CatalogContext } from "./catalog-client";

export async function listTaxRates(
  db: CatalogClient,
  { organizationId }: CatalogContext,
): Promise<TaxRateView[]> {
  const rates = await db.taxRate.findMany({
    where: { organizationId, archivedAt: null },
    select: { id: true, name: true, percent: true },
    orderBy: [{ percent: "desc" }, { name: "asc" }, { id: "asc" }],
  });
  return rates.map((rate) => ({ ...rate, percent: rate.percent.toFixed() }));
}
