import type { Prisma } from "@/generated/prisma/client";

export function suspendedUserWhere(now: Date): Prisma.UserWhereInput {
  return {
    banned: true,
    OR: [{ banExpires: null }, { banExpires: { gte: now } }],
  };
}

export function activeUserWhere(now: Date): Prisma.UserWhereInput {
  // WHY: a NOT of the suspended condition would lose the rows where banned is NULL.
  return {
    OR: [{ banned: false }, { banned: null }, { banExpires: { lt: now } }],
  };
}
