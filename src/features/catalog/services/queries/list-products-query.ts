import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import type { ProductRow } from "../../contracts/catalog.types";
import { readProductListFilters } from "../../contracts/product-list.schemas";

function searchWhere(
  organizationId: string,
  search: string | undefined,
): Prisma.ProductWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return {
    OR: [
      { name: text },
      {
        variants: { some: { organizationId, archivedAt: null, code: text } },
      },
    ],
  };
}

export async function listProductsQuery(
  input: unknown,
): Promise<PaginatedResult<ProductRow>> {
  const { organizationId } = await requirePermission("catalog.view");
  const { page, pageSize, search, archived, sortDir } =
    readProductListFilters(input);
  const where = {
    ...searchWhere(organizationId, search),
    organizationId,
    archivedAt: archived ? archivedOnly : null,
  } satisfies Prisma.ProductWhereInput;
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.product.count({ where }),
        find: (window) =>
          prisma.product.findMany({
            ...window,
            where,
            orderBy: [{ name: sortDir }, { id: "asc" }],
            select: {
              id: true,
              name: true,
              unit: { select: { name: true } },
              taxRate: { select: { name: true } },
              variants: {
                where: { organizationId, archivedAt: null },
                orderBy: [{ position: "asc" }, { id: "asc" }],
                select: { code: true },
              },
            },
          }),
      },
    ],
  });
  return {
    ...result,
    items: result.items.map(({ unit, taxRate, variants, ...product }) => ({
      ...product,
      codes: variants.map(({ code }) => code),
      unitName: unit.name,
      taxRateName: taxRate.name,
    })),
  };
}
