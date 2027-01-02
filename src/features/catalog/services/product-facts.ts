import { isId } from "@/shared/lib/ids";
import type { ProductFacts } from "../contracts/catalog.types";
import type { CatalogClient, CatalogContext } from "./catalog-client";
import { variantLabel } from "./variant-label";

export async function productFactsFor(
  db: CatalogClient,
  { organizationId }: CatalogContext,
  variantIds: readonly string[],
): Promise<Map<string, ProductFacts>> {
  const variants = await db.productVariant.findMany({
    where: {
      organizationId,
      id: { in: variantIds.filter(isId) },
      archivedAt: null,
      product: { archivedAt: null },
    },
    select: {
      id: true,
      code: true,
      name: true,
      product: {
        select: {
          name: true,
          description: true,
          unit: { select: { name: true, quantityDigits: true } },
          taxRate: { select: { id: true, name: true, percent: true } },
        },
      },
    },
  });
  return new Map(
    variants.map(({ id, code, name, product }) => [
      id,
      {
        code,
        name: variantLabel(product.name, name),
        description: product.description ?? "",
        unitName: product.unit.name,
        quantityDigits: product.unit.quantityDigits,
        taxRateId: product.taxRate.id,
        taxRateName: product.taxRate.name,
        taxPercent: product.taxRate.percent.toFixed(),
      },
    ]),
  );
}
