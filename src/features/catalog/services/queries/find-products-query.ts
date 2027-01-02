import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type {
  FindProductsInput,
  FoundProducts,
} from "../../contracts/catalog-for-ai.schemas";
import { variantLabel } from "../variant-label";
import { variantSearchWhere } from "../variant-search";

export async function findProductsQuery({
  search,
  ...window
}: FindProductsInput): Promise<FoundProducts> {
  const { organizationId } = await requirePermission("catalog.view");
  const rows = await prisma.productVariant.findMany({
    ...rowsOfWindow(window),
    where: variantSearchWhere(organizationId, search),
    orderBy: [{ product: { name: "asc" } }, { position: "asc" }, { id: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      product: { select: { name: true, unit: { select: { name: true } } } },
    },
  });
  const { items, hasMore } = toOffsetPage(rows, window);
  return {
    items: items.map(({ id, code, name, product }) => ({
      variantId: id,
      code,
      name: variantLabel(product.name, name),
      unit: product.unit.name,
    })),
    hasMore,
  };
}
