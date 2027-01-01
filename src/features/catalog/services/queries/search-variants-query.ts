import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { containsText } from "@/shared/lib/list/search-text";
import {
  OPTIONS_TO_READ,
  toOptionPage,
  type OptionPage,
} from "@/shared/lib/options/option-page";
import { prisma } from "@/shared/lib/prisma";
import { variantLabel } from "../variant-label";

export async function searchVariantsQuery(
  search: string | undefined,
): Promise<OptionPage> {
  const { organizationId } = await requirePermission("catalog.view");
  const variants = await prisma.productVariant.findMany({
    where: {
      organizationId,
      archivedAt: null,
      product: {
        archivedAt: null,
      },
      ...(search === undefined
        ? {}
        : {
            OR: [
              { code: containsText(search) },
              { name: containsText(search) },
              { product: { name: containsText(search) } },
            ],
          }),
    },
    select: {
      id: true,
      code: true,
      name: true,
      product: { select: { name: true } },
    },
    orderBy: [{ product: { name: "asc" } }, { position: "asc" }, { id: "asc" }],
    take: OPTIONS_TO_READ,
  });
  return toOptionPage(
    variants.map(({ id, code, name, product }) => ({
      value: id,
      label: `${code} · ${variantLabel(product.name, name)}`,
    })),
  );
}
