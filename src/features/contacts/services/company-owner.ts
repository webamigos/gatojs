import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { refusal } from "./refusal";

export async function assertOwnerIsMember(
  tx: DataScopeClient,
  organizationId: string,
  ownerId: string | null | undefined,
): Promise<void> {
  if (
    ownerId !== null &&
    ownerId !== undefined &&
    !(await isMember(tx, organizationId, ownerId))
  ) {
    throw refusal("contacts.owner-not-member");
  }
}

export async function isMember(
  tx: DataScopeClient,
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const member = await tx.member.findFirst({
    where: { organizationId, userId },
    select: { id: true },
  });
  return member !== null;
}
