import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import { readPriceFilters } from "../../contracts/price-list.schemas";
import type { VariantPrices } from "../../contracts/price.types";
import { priceStep } from "../price-step";
import { variantLabel } from "../variant-label";

export async function listPricesQuery(
  priceListId: string,
  input: unknown,
): Promise<PaginatedResult<VariantPrices>> {
  const { organizationId } = await requirePermission("catalog.view");
  const { page, pageSize, search, missing, sortDir } = readPriceFilters(input);
  const ofList = { organizationId, priceListId };
  const where = {
    organizationId,
    archivedAt: null,
    product: { archivedAt: null },
    ...(search === undefined
      ? {}
      : {
          OR: [
            { code: containsText(search) },
            { name: containsText(search) },
            { product: { name: containsText(search) } },
          ],
        }),
    ...(missing ? { prices: { none: ofList } } : {}),
  } satisfies Prisma.ProductVariantWhereInput;
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.productVariant.count({ where }),
        find: (window) =>
          prisma.productVariant.findMany({
            ...window,
            where,
            orderBy: [
              { product: { name: sortDir } },
              { productId: "asc" },
              { position: "asc" },
              { id: "asc" },
            ],
            select: {
              id: true,
              code: true,
              name: true,
              product: {
                select: {
                  name: true,
                  unit: { select: { name: true, quantityDigits: true } },
                },
              },
              prices: {
                where: ofList,
                orderBy: { minQuantity: "asc" },
                select: { minQuantity: true, unitPrice: true },
              },
            },
          }),
      },
    ],
  });
  return {
    ...result,
    items: result.items.map(({ id, code, name, product, prices }) => ({
      variantId: id,
      code,
      name: variantLabel(product.name, name),
      unitName: product.unit.name,
      quantityDigits: product.unit.quantityDigits,
      steps: prices.map(priceStep),
    })),
  };
}
