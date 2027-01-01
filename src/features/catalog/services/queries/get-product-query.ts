import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { ProductDetails } from "../../contracts/catalog.types";

export async function getProductQuery(
  id: string,
): Promise<ProductDetails | null> {
  const { organizationId } = await requirePermission("catalog.view");
  if (!isId(id)) {
    return null;
  }
  const found = await prisma.product.findFirst({
    where: { id, organizationId, archivedAt: anyArchiveState },
    select: {
      id: true,
      name: true,
      description: true,
      updatedAt: true,
      archivedAt: true,
      unit: { select: { id: true, name: true } },
      taxRate: { select: { id: true, name: true } },
      variants: {
        where: { organizationId, archivedAt: anyArchiveState },
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { id: true, code: true, name: true, archivedAt: true },
      },
    },
  });
  if (found === null) {
    return null;
  }
  const { updatedAt, variants, ...product } = found;
  return {
    ...product,
    version: recordVersion(updatedAt),
    variants: variants.map(({ archivedAt, ...variant }) => ({
      ...variant,
      isArchived: archivedAt !== null,
    })),
  };
}
