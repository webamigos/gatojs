import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { UnitView } from "../../contracts/catalog.types";

export async function listUnitsQuery(): Promise<UnitView[]> {
  const { organizationId } = await requirePermission("catalog.view");
  const units = await prisma.catalogUnit.findMany({
    where: { organizationId },
    select: {
      id: true,
      name: true,
      quantityDigits: true,
      products: {
        where: { organizationId, archivedAt: anyArchiveState },
        select: { id: true },
        take: 1,
      },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return units.map(({ products, ...unit }) => ({
    ...unit,
    isUsed: products.length > 0,
  }));
}
