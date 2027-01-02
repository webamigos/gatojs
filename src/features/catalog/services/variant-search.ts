import type { Prisma } from "@/generated/prisma/client";
import { containsText } from "@/shared/lib/list/search-text";

function textWhere(
  search: string | undefined,
): Prisma.ProductVariantWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return {
    OR: [{ code: text }, { name: text }, { product: { name: text } }],
  };
}

export function variantSearchWhere(
  organizationId: string,
  search: string | undefined,
) {
  return {
    ...textWhere(search),
    organizationId,
    archivedAt: null,
    product: { archivedAt: null },
  } satisfies Prisma.ProductVariantWhereInput;
}
