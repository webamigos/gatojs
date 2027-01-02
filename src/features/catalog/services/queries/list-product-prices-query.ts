import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { ProductPriceList } from "../../contracts/price.types";
import { priceStep } from "../price-step";

export async function listProductPricesQuery(
  productId: string,
): Promise<ProductPriceList[]> {
  const { organizationId } = await requirePermission("catalog.view");
  if (!isId(productId)) {
    return [];
  }
  const ofProduct = { organizationId, archivedAt: null, productId };
  const lists = await prisma.priceList.findMany({
    where: {
      organizationId,
      archivedAt: null,
      items: { some: { organizationId, variant: ofProduct } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      currency: true,
      items: {
        where: { organizationId, variant: ofProduct },
        orderBy: [{ variant: { position: "asc" } }, { minQuantity: "asc" }],
        select: {
          minQuantity: true,
          unitPrice: true,
          variant: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });
  return lists.map(({ id, name, currency, items }) => ({
    priceListId: id,
    priceListName: name,
    currency,
    variants: [...new Set(items.map(({ variant }) => variant.id))].map(
      (variantId) => {
        const prices = items.filter(({ variant }) => variant.id === variantId);
        const [{ variant }] = prices;
        return {
          code: variant.code,
          name: variant.name,
          steps: prices.map(priceStep),
        };
      },
    ),
  }));
}
