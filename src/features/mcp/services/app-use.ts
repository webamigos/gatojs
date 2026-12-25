import type { Prisma } from "@/generated/prisma/client";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";

// WHY: an app without a consent is deleted 30 days after its last use. A failure only makes the app
// look older, so it must not stop the step that uses the app.
export async function noteUseOfApps(
  apps: Prisma.OauthClientWhereInput,
): Promise<void> {
  try {
    await prisma.oauthClient.updateMany({
      where: apps,
      data: { updatedAt: new Date() },
    });
  } catch (error) {
    logger.warn("[MCP] The last use of an app was not noted", {
      err: errorNameOf(error),
    });
  }
}
