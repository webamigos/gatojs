import type { GenericEndpointContext } from "better-auth";
import { APIError, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { prisma } from "@/shared/lib/prisma";

export const UNLINK_ACCOUNT_PATH = "/unlink-account";

export async function assertPasswordNotUnlinked(
  ctx: GenericEndpointContext,
): Promise<void> {
  const session = await getAuthoritativeSessionFromCtx(ctx);
  if (!session) {
    // WHY: better-auth answers null also when the session read fails, and the endpoint could then
    // accept the cached cookie, so a missing session must stop here.
    throw new APIError("UNAUTHORIZED", {
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
  }
  const protectedAccounts = await prisma.account.findMany({
    where: {
      userId: session.user.id,
      providerId: "credential",
      user: { twoFactorEnabled: true },
    },
    select: { id: true },
  });
  const accountId = (ctx.body as { accountId?: unknown } | undefined)
    ?.accountId;
  if (protectedAccounts.some(({ id }) => id === accountId)) {
    throw new APIError("FORBIDDEN", {
      code: "TWO_FACTOR_NEEDS_PASSWORD",
      message: "Turn off two-factor authentication first",
    });
  }
}
