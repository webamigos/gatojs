import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { ProductCosts } from "../../contracts/cost.types";
import { readProductCosts } from "../costs";
import { readSettings } from "../settings";

export async function getCostsQuery(
  productId: string,
): Promise<ProductCosts | null> {
  const context = await requirePermission("catalog.view");
  const { organizationId } = context;
  const { version, minMarginPercent, costs } = await readProductCosts(
    prisma,
    context,
    productId,
  );
  if (!isId(productId)) {
    return null;
  }
  const product = await prisma.product.findFirst({
    where: { id: productId, organizationId, archivedAt: anyArchiveState },
    select: {
      variants: {
        where: { organizationId, archivedAt: null },
        orderBy: { position: "asc" },
        select: { id: true, code: true, name: true },
      },
    },
  });
  if (product === null) {
    return null;
  }
  const { currency, defaultMinMarginPercent } = await readSettings(
    prisma,
    context,
  );
  return {
    productId,
    version,
    currency,
    minMarginPercent,
    defaultMinMarginPercent,
    variants: product.variants.map(({ id, code, name }) => ({
      variantId: id,
      code,
      name,
      cost: costs.get(id) ?? null,
    })),
  };
}
