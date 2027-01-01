import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { DomainError } from "@/shared/utils/error-handling";

const NOT_MEMBER = "contacts.owner-not-member";

export async function assertOwnerIsMember(
  tx: DataScopeClient,
  organizationId: string,
  ownerId: string | null | undefined,
): Promise<void> {
  if (ownerId === null || ownerId === undefined) {
    return;
  }
  const member = await tx.member.findFirst({
    where: { organizationId, userId: ownerId },
    select: { id: true },
  });
  if (member === null) {
    throw new DomainError(NOT_MEMBER, { code: NOT_MEMBER });
  }
}
