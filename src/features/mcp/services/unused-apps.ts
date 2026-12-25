import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { TransactionClient } from "./pending-codes";

const UNUSED_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const MOST_APPS_AT_ONCE = 100;

// WHY: storing a consent locks the row of its app. An app that is being connected is skipped here,
// and a consent for a locked app waits.
function lockUnusedApps(
  tx: TransactionClient,
  usedBefore: Date,
): Promise<{ id: string }[]> {
  return withoutTenantScope(
    "mcp: registered apps nobody uses",
    () => tx.$queryRaw<{ id: string }[]>`
    SELECT id::text AS "id"
      FROM oauth_clients app
     WHERE updated_at < ${usedBefore}
       AND created_at < ${usedBefore}
       AND disabled IS NOT TRUE
       AND skip_consent IS NOT TRUE
       AND NOT EXISTS (
         SELECT 1 FROM oauth_consents WHERE client_id = app.client_id
       )
     ORDER BY GREATEST(updated_at, created_at), id
     LIMIT ${MOST_APPS_AT_ONCE}
       FOR UPDATE OF app SKIP LOCKED`,
  );
}

async function deleteInTransaction(
  tx: TransactionClient,
  usedBefore: Date,
): Promise<void> {
  const apps = await lockUnusedApps(tx, usedBefore);
  if (apps.length === 0) {
    return;
  }
  // WHY: a consent can be stored after the query above chose the apps and before it locked them.
  await tx.oauthClient.deleteMany({
    where: { id: { in: apps.map(({ id }) => id) }, consents: { none: {} } },
  });
}

export async function deleteUnusedApps(): Promise<void> {
  const usedBefore = new Date(Date.now() - UNUSED_AFTER_MS);
  try {
    await prisma.$transaction((tx) => deleteInTransaction(tx, usedBefore));
  } catch (error) {
    logger.warn("[MCP] Unused apps were not deleted", {
      err: errorNameOf(error),
    });
  }
}
