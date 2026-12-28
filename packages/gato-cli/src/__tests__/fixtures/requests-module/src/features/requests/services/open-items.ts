import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";

export async function countOpenItems(
  { organizationId }: OrgContext,
  requestIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = await prisma.requestItem.groupBy({
    by: ["requestId"],
    where: { organizationId, requestId: { in: [...requestIds] } },
    _count: { _all: true },
  });
  return new Map(
    counts.map(({ requestId, _count }) => [requestId, _count._all]),
  );
}
