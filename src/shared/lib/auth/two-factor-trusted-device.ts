import type { GenericEndpointContext } from "better-auth";
import { prisma } from "@/shared/lib/prisma";

const TRUST_COOKIE = "trust_device";
const TRUST_RECORD_PREFIX = "trust-device-";

export async function forgetTrustedDevice(
  ctx: GenericEndpointContext,
): Promise<void> {
  const value = await ctx.getSignedCookie(
    ctx.context.createAuthCookie(TRUST_COOKIE).name,
    ctx.context.secret,
  );
  const identifier = value ? value.split("!")[1] : undefined;
  if (identifier?.startsWith(TRUST_RECORD_PREFIX)) {
    await prisma.verification.deleteMany({ where: { identifier } });
  }
}
