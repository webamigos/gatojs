import type { DataScopeClient } from "@/shared/lib/auth/data-scope";

export async function areMembers(
  tx: DataScopeClient,
  organizationId: string,
  userIds: readonly string[],
): Promise<boolean> {
  throw new Error("not implemented");
}
