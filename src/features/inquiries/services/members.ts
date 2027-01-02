import type { DataScopeClient } from "@/shared/lib/auth/data-scope";

export async function areMembers(
  tx: DataScopeClient,
  organizationId: string,
  userIds: readonly string[],
): Promise<boolean> {
  const count = await tx.member.count({
    where: { organizationId, userId: { in: [...userIds] } },
  });
  return count === userIds.length;
}
