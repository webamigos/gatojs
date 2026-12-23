import type { Prisma } from "@/generated/prisma/client";

interface SessionStore {
  session: {
    deleteMany(args: { where: Prisma.SessionWhereInput }): PromiseLike<unknown>;
  };
}

export async function endUserSessions(
  store: SessionStore,
  userId: string,
  options: { exceptSessionId?: string } = {},
): Promise<void> {
  const { exceptSessionId } = options;
  await store.session.deleteMany({
    where: {
      OR: [{ userId }, { impersonatedBy: userId }],
      ...(exceptSessionId === undefined
        ? {}
        : { id: { not: exceptSessionId } }),
    },
  });
}
