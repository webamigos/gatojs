import { hashPassword, symmetricEncrypt } from "better-auth/crypto";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

export const TWO_FACTOR_SECRET = "12345678901234567890";
export const BACKUP_CODE_1 = "aB3dE-fG7hJ";
export const BACKUP_CODE_2 = "Kx9Lm-2PqRs";

export type FactorState = "on" | "unconfirmed" | "none";

async function storeFactor(
  userId: string,
  state: Exclude<FactorState, "none">,
): Promise<void> {
  const key = (await auth.$context).secretConfig;
  await prisma.twoFactor.create({
    data: {
      userId,
      secret: await symmetricEncrypt({ key, data: TWO_FACTOR_SECRET }),
      backupCodes: await symmetricEncrypt({
        key,
        data: JSON.stringify([BACKUP_CODE_1, BACKUP_CODE_2]),
      }),
      verified: state === "on",
    },
  });
}

export async function createPasswordUser(input: {
  email: string;
  password: string;
  factor: FactorState;
  role?: "user" | "admin" | "superadmin";
  emailVerified?: boolean;
}): Promise<{ id: string; passwordAccountId: string }> {
  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.email.split("@")[0] ?? input.email,
      emailVerified: input.emailVerified ?? true,
      role: input.role ?? "user",
    },
    select: { id: true },
  });
  const account = await prisma.account.create({
    data: {
      userId: user.id,
      accountId: user.id,
      providerId: "credential",
      password: await hashPassword(input.password),
    },
    select: { id: true },
  });
  if (input.factor !== "none") {
    await storeFactor(user.id, input.factor);
  }
  if (input.factor === "on") {
    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: true },
    });
  }
  return { id: user.id, passwordAccountId: account.id };
}

export async function storeKnownSecret(userId: string): Promise<void> {
  const key = (await auth.$context).secretConfig;
  await prisma.twoFactor.update({
    where: { userId },
    data: { secret: await symmetricEncrypt({ key, data: TWO_FACTOR_SECRET }) },
  });
}
