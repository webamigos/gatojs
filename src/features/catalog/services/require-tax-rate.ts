import { isId } from "@/shared/lib/ids";
import type { TaxRateFacts } from "../contracts/catalog.types";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "./catalog-client";

export async function requireTaxRate(
  db: CatalogClient,
  { organizationId }: CatalogContext,
  taxRateId: string,
): Promise<TaxRateFacts> {
  const rate = isId(taxRateId)
    ? await db.taxRate.findFirst({
        where: { id: taxRateId, organizationId, archivedAt: null },
        select: { id: true, name: true, percent: true },
      })
    : null;
  if (rate === null) {
    throw refusal("catalog.tax-rate-not-found");
  }
  return { ...rate, percent: rate.percent.toFixed() };
}
