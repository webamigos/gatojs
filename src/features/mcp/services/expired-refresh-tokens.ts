import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";

export interface RefreshTokenOwner {
  userId: string;
  clientId: string;
  organizationId: string | null;
}

// WHY: each refresh stores a new row and the library deletes none by age. Only expired rows go,
// because it needs a revoked row that is not expired to notice that a token is used again.
export async function deleteExpiredRefreshTokens(
  { userId, clientId, organizationId }: RefreshTokenOwner,
  now: Date,
): Promise<void> {
  try {
    await prisma.oauthRefreshToken.deleteMany({
      where: {
        userId,
        clientId,
        referenceId: organizationId,
        expiresAt: { lt: now },
      },
    });
  } catch (error) {
    logger.warn("[MCP] Expired refresh tokens were not deleted", {
      clientId,
      err: errorNameOf(error),
    });
  }
}
