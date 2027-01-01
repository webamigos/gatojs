import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { PriceListDetails } from "../../contracts/price.types";
import { periodOf } from "../price-list-period";

export async function getPriceListQuery(
  id: string,
): Promise<PriceListDetails | null> {
  const { organizationId } = await requirePermission("catalog.view");
  if (!isId(id)) {
    return null;
  }
  const found = await prisma.priceList.findFirst({
    where: { id, organizationId, archivedAt: anyArchiveState },
    select: {
      name: true,
      currency: true,
      forEveryone: true,
      validFrom: true,
      validTo: true,
      updatedAt: true,
      archivedAt: true,
      groups: {
        where: { organizationId },
        orderBy: [{ group: { nameKey: "asc" } }, { id: "asc" }],
        select: { group: { select: { id: true, name: true } } },
      },
      items: { where: { organizationId }, take: 1, select: { id: true } },
    },
  });
  if (found === null) {
    return null;
  }
  const { updatedAt, validFrom, validTo, items, ...list } = found;
  const groups = list.groups.map(({ group }) => group);
  const sameStart = await prisma.priceList.findMany({
    where: {
      organizationId,
      archivedAt: null,
      id: { not: id },
      currency: list.currency,
      validFrom,
      OR: [
        ...(list.forEveryone ? [{ forEveryone: true }] : []),
        {
          groups: {
            some: { organizationId, groupId: { in: groups.map((g) => g.id) } },
          },
        },
      ],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return {
    ...list,
    ...periodOf({ validFrom, validTo }),
    id,
    version: recordVersion(updatedAt),
    groups,
    hasPrices: items.length > 0,
    sameStart: list.archivedAt === null ? sameStart : [],
  };
}
