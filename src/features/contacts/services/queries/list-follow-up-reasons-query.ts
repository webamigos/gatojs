import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { FollowUpReasonRow } from "../../contracts/follow-up.types";

export async function listFollowUpReasonsQuery(): Promise<FollowUpReasonRow[]> {
  const { organizationId } = await requirePermission("contacts.view");
  const reasons = await prisma.followUpReason.findMany({
    where: { organizationId },
    select: {
      id: true,
      name: true,
      _count: {
        select: { followUps: { where: { organizationId, closedAt: null } } },
      },
    },
    orderBy: [{ nameKey: "asc" }, { id: "asc" }],
  });
  return reasons.map(({ id, name, _count }) => ({
    id,
    name,
    isUsed: _count.followUps > 0,
  }));
}
