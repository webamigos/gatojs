import { prisma } from "@/shared/lib/prisma";

const VERIFICATION_EXPIRY = new Date("2099-01-01T00:00:00.000Z");

export async function storeVerifications(
  rows: readonly { identifier: string; value: string }[],
): Promise<void> {
  await prisma.verification.createMany({
    data: rows.map((row) => ({ ...row, expiresAt: VERIFICATION_EXPIRY })),
  });
}

export async function verificationIdentifiers(): Promise<string[]> {
  const rows = await prisma.verification.findMany({
    select: { identifier: true },
    orderBy: { identifier: "asc" },
  });
  return rows.map(({ identifier }) => identifier).sort();
}

export async function twoFactorStateOf(userId: string) {
  const { twoFactorEnabled } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return {
    twoFactorEnabled,
    factorRows: await prisma.twoFactor.count({ where: { userId } }),
    sessions: await prisma.session.count({ where: { userId } }),
  };
}
