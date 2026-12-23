import { USER_ROLES, type UserRole } from "@/shared/lib/auth/roles";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { announceRemovedMemberships } from "./announce-removed-memberships";
import {
  lockAdminSet,
  remainingActiveAdmins,
  soleOwnerOrganizationCount,
} from "./last-admin-guard";
import {
  lockMembershipsOfUser,
  lockOrganizationsOfUserAgainstDelete,
  lockUser,
} from "./row-locks";

const REMOVE_TIMEOUT_MS = 60_000;

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

type OnApplied = (tx: TransactionClient) => Promise<void>;

export async function deleteUserOfFailedSignup(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.user.deleteMany({ where: { id: userId } });
}

export type BanOutcome = "applied" | "lost-write" | "last-admin";

export async function applyBan(input: {
  userId: string;
  reason: string;
  banExpires: Date | null;
  now: Date;
  actorIsSuperadmin: boolean;
  targetIsGlobalAdmin: boolean;
  onApplied?: OnApplied;
}): Promise<BanOutcome> {
  return prisma.$transaction(async (tx) => {
    await lockAdminSet(tx);
    if (input.targetIsGlobalAdmin) {
      const remaining = await remainingActiveAdmins(tx, {
        excludeUserId: input.userId,
        now: input.now,
      });
      if (remaining === 0) {
        return "last-admin";
      }
    }
    const { count } = await tx.user.updateMany({
      where: {
        id: input.userId,
        OR: [
          { banned: false },
          { banned: null },
          { banExpires: { lt: input.now } },
        ],
        ...(input.actorIsSuperadmin
          ? {}
          : { NOT: { role: { contains: USER_ROLES.SUPERADMIN } } }),
      },
      data: {
        banned: true,
        banReason: input.reason,
        banExpires: input.banExpires,
      },
    });
    if (count !== 1) {
      return "lost-write";
    }
    await tx.session.deleteMany({ where: { userId: input.userId } });
    await input.onApplied?.(tx);
    return "applied";
  });
}

export async function applyUnban(input: {
  userId: string;
  now: Date;
  onApplied?: OnApplied;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: {
        id: input.userId,
        banned: true,
        OR: [{ banExpires: null }, { banExpires: { gte: input.now } }],
      },
      data: { banned: false, banReason: null, banExpires: null },
    });
    if (count !== 1) {
      return false;
    }
    await input.onApplied?.(tx);
    return true;
  });
}

export async function purgeSessions(
  userId: string,
  onApplied?: OnApplied,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { userId } });
    await onApplied?.(tx);
  });
}

export type RoleOutcome = "applied" | "lost-write" | "last-admin";

export async function applyRole(input: {
  userId: string;
  role: UserRole;
  readRole: UserRole;
  now: Date;
  actorIsSuperadmin: boolean;
  losesAnAdmin: boolean;
  onApplied?: OnApplied;
}): Promise<RoleOutcome> {
  return prisma.$transaction(async (tx) => {
    await lockAdminSet(tx);
    if (input.losesAnAdmin) {
      const remaining = await remainingActiveAdmins(tx, {
        excludeUserId: input.userId,
        now: input.now,
      });
      if (remaining === 0) {
        return "last-admin";
      }
    }
    const { count } = await tx.user.updateMany({
      where: {
        id: input.userId,
        role: input.readRole,
        ...(input.actorIsSuperadmin
          ? {}
          : { NOT: { role: { contains: USER_ROLES.SUPERADMIN } } }),
      },
      data: { role: input.role },
    });
    if (count !== 1) {
      return "lost-write";
    }
    if (input.role !== input.readRole) {
      await tx.session.deleteMany({ where: { userId: input.userId } });
    }
    await input.onApplied?.(tx);
    return "applied";
  });
}

export type RemoveOutcome =
  "applied" | "lost-write" | "last-admin" | "last-owner";

export interface RemoveResult {
  outcome: RemoveOutcome;
  organizationIds: string[];
}

type RemoveTransactionResult =
  | {
      outcome: "applied";
      organizationIds: string[];
      afterCommit: () => Promise<void>;
    }
  | { outcome: "last-admin" | "last-owner"; organizationIds: [] };

interface RemoveInput {
  userId: string;
  actorUserId: string | null;
  readRole: string;
  now: Date;
  actorIsSuperadmin: boolean;
  targetIsGlobalAdmin: boolean;
  onApplied?: OnApplied;
}

class RemoveLostWrite extends Error {
  name = "RemoveLostWrite";
}

export async function applyRemove(input: RemoveInput): Promise<RemoveResult> {
  const result = await removeOrLoseWrite(input);
  if (result.outcome !== "applied") {
    return result;
  }
  const { outcome, organizationIds, afterCommit } = result;
  await afterCommit();
  return { outcome, organizationIds };
}

async function removeOrLoseWrite(
  input: RemoveInput,
): Promise<
  RemoveTransactionResult | { outcome: "lost-write"; organizationIds: [] }
> {
  try {
    return await removeInTransaction(input);
  } catch (error) {
    if (error instanceof RemoveLostWrite) {
      return { outcome: "lost-write", organizationIds: [] };
    }
    throw error;
  }
}

// WHY: deleting an organization locks it before the rows inside it, so a removal locks the
// organizations before the member rows; the user comes first, so no membership is added.
async function lockAccount(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await lockUser(tx, userId);
  await lockOrganizationsOfUserAgainstDelete(tx, userId);
  await lockMembershipsOfUser(tx, userId);
}

async function removeInTransaction(
  input: RemoveInput,
): Promise<RemoveTransactionResult> {
  return prisma.$transaction(
    async (tx) => {
      await lockAdminSet(tx);
      if (input.targetIsGlobalAdmin) {
        const remaining = await remainingActiveAdmins(tx, {
          excludeUserId: input.userId,
          now: input.now,
        });
        if (remaining === 0) {
          return { outcome: "last-admin", organizationIds: [] };
        }
      }
      await lockAccount(tx, input.userId);
      if ((await soleOwnerOrganizationCount(tx, input.userId)) > 0) {
        return { outcome: "last-owner", organizationIds: [] };
      }
      const memberships = await withoutTenantScope(
        "users: memberships of a removed user",
        () =>
          tx.member.findMany({
            where: { userId: input.userId },
          }),
      );
      const afterCommit = await announceRemovedMemberships(
        tx,
        memberships,
        input.actorUserId,
      );
      await tx.session.deleteMany({ where: { userId: input.userId } });
      const { count } = await tx.user.deleteMany({
        where: {
          id: input.userId,
          role: input.readRole,
          ...(input.actorIsSuperadmin
            ? {}
            : { NOT: { role: { contains: USER_ROLES.SUPERADMIN } } }),
        },
      });
      if (count === 0) {
        // WHY: throwing rolls back the events and the session purge when the compare-and-set lost
        throw new RemoveLostWrite();
      }
      await input.onApplied?.(tx);
      return {
        outcome: "applied",
        organizationIds: memberships.map((member) => member.organizationId),
        afterCommit,
      };
    },
    { timeout: REMOVE_TIMEOUT_MS },
  );
}
