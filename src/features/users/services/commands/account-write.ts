import { USER_ROLES } from "@/shared/lib/auth/roles";
import { prisma } from "@/shared/lib/prisma";

export async function applyBan(input: {
  userId: string;
  reason: string;
  banExpires: Date | null;
  now: Date;
  actorIsSuperadmin: boolean;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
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
    return count === 1;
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
