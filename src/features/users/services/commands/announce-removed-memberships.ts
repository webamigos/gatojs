import { emitEvent } from "@/shared/lib/events";
import { MAX_STORED_ROLE_LENGTH } from "@/shared/lib/events/core-events";
import { logger } from "@/shared/lib/logger";
import type { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export interface RemovedMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
}

type AfterCommit = () => Promise<void>;

function fitsTheEvent({ role }: RemovedMembership): boolean {
  return role.length <= MAX_STORED_ROLE_LENGTH;
}

function logUnannounced(membership: RemovedMembership): void {
  logger.error("[USERS] Membership removed without an event: role too long", {
    memberId: membership.id,
    organizationId: membership.organizationId,
    userId: membership.userId,
  });
}

function inOrganizationOfMembership<T>(
  organizationId: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withoutTenantScope(
    "users: a removed membership belongs to its own organization",
    () => runInRequestOrganization({ organizationId }, fn),
  );
}

export async function announceRemovedMemberships(
  tx: TransactionClient,
  memberships: readonly RemovedMembership[],
  actorUserId: string | null,
): Promise<AfterCommit> {
  const deliveries: AfterCommit[] = [];
  for (const membership of memberships.filter(fitsTheEvent)) {
    const { id: memberId, organizationId, userId, role } = membership;
    const { afterCommit } = await inOrganizationOfMembership(
      organizationId,
      () =>
        emitEvent(
          { organizationId, actorUserId, serviceMode: false },
          "organizations.member-removed",
          { memberId, userId, role },
          { tx },
        ),
    );
    deliveries.push(() =>
      inOrganizationOfMembership(organizationId, afterCommit),
    );
  }
  return async () => {
    memberships
      .filter((membership) => !fitsTheEvent(membership))
      .forEach(logUnannounced);
    for (const deliver of deliveries) {
      await deliver();
    }
  };
}
