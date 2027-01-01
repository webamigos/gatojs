import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { GroupRow } from "../../contracts/group.types";
import { companyScope } from "../company-scope";

export async function listGroupsQuery(): Promise<GroupRow[]> {
  const context = await requirePermission("contacts.view");
  const { organizationId } = context;
  const groups = await prisma.companyGroup.findMany({
    where: { organizationId },
    select: {
      id: true,
      name: true,
      _count: {
        select: {
          companies: {
            where: companyScope.where(context, {
              organizationId,
              archivedAt: anyArchiveState,
            }),
          },
        },
      },
    },
    orderBy: [{ nameKey: "asc" }, { id: "asc" }],
  });
  return groups.map(({ id, name, _count }) => ({
    id,
    name,
    companyCount: _count.companies,
  }));
}
