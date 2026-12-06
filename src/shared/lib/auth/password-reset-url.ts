import { generateId } from "better-auth";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

const DEFAULT_RESET_TOKEN_TTL_SECONDS = 60 * 60;
const RESET_PASSWORD_PATH = "/reset-password";

export async function createPasswordResetUrl(userId: string): Promise<string> {
  const context = await auth.$context;
  const token = generateId(24);
  const ttlSeconds =
    context.options.emailAndPassword?.resetPasswordTokenExpiresIn ??
    DEFAULT_RESET_TOKEN_TTL_SECONDS;
  await prisma.verification.create({
    data: {
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    },
  });
  const callbackURL = encodeURIComponent(RESET_PASSWORD_PATH);
  return `${context.baseURL}/reset-password/${token}?callbackURL=${callbackURL}`;
}
