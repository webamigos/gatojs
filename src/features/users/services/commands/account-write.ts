import { USER_ROLES, type UserRole } from "@/shared/lib/auth/roles";
import { prisma } from "@/shared/lib/prisma";
import { lockAdminSet, remainingActiveAdmins } from "./last-admin-guard";

export type BanOutcome = "applied" | "lost-write" | "last-admin";

export async function applyBan(input: {
  userId: string;
  reason: string;
  banExpires: Date | null;
  now: Date;
  actorIsSuperadmin: boolean;
  targetIsGlobalAdmin: boolean;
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
    if (count === 1) {
      await tx.session.deleteMany({ where: { userId: input.userId } });
    }
    return count === 1 ? "applied" : "lost-write";
  });
}

export async function applyUnban(input: {
  userId: string;
  now: Date;
}): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: {
      id: input.userId,
      banned: true,
      OR: [{ banExpires: null }, { banExpires: { gte: input.now } }],
    },
    data: { banned: false, banReason: null, banExpires: null },
  });
  return count === 1;
}

export async function purgeSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

export type RoleOutcome = "applied" | "lost-write" | "last-admin";

export async function applyRole(input: {
  userId: string;
  role: UserRole;
  readRole: UserRole;
  now: Date;
  actorIsSuperadmin: boolean;
  losesAnAdmin: boolean;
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
    return count === 1 ? "applied" : "lost-write";
  });
}
