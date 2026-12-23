import "server-only";

import { auth } from "@/shared/lib/auth";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { countBackupCodes } from "@/shared/lib/auth/two-factor-backup-codes";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { TwoFactorState } from "../../contracts/two-factor.types";

async function readableBackupCodes(
  userId: string,
  encrypted: string,
): Promise<number> {
  try {
    const { secretConfig } = await auth.$context;
    return await countBackupCodes(encrypted, secretConfig);
  } catch (error) {
    logger.error("[AUTH] Backup codes left could not be counted", {
      userId,
      error,
    });
    return 0;
  }
}

export async function getTwoFactorStateQuery(): Promise<TwoFactorState> {
  const { userId } = await getOrgContext();
  const { twoFactorEnabled, twoFactor, accounts } =
    await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        twoFactorEnabled: true,
        twoFactor: { select: { backupCodes: true } },
        accounts: {
          where: { providerId: "credential", password: { not: null } },
          select: { id: true },
          take: 1,
        },
      },
    });
  if (accounts.length === 0) {
    return { status: "needs-password" };
  }
  if (twoFactorEnabled !== true) {
    return { status: "off" };
  }
  return {
    status: "on",
    remainingBackupCodes:
      twoFactor === null
        ? 0
        : await readableBackupCodes(userId, twoFactor.backupCodes),
  };
}
