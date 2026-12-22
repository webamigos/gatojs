import type { JobContext, JobScope } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { retentionCutoff } from "./retention-cutoff";

const BATCH_SIZE = 5000;

export async function pruneAccountAuditLogs(
  olderThanDays: number,
  ctx: JobContext<JobScope>,
): Promise<void> {
  const cutoff = retentionCutoff(ctx.enqueuedAt, olderThanDays);
  let deleted = 0;
  let selected: number;
  do {
    ctx.signal.throwIfAborted();
    const rows = await prisma.accountAuditLog.findMany({
      where: { createdAt: { lt: cutoff } },
      select: { id: true },
      take: BATCH_SIZE,
    });
    const { count } = await prisma.accountAuditLog.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    selected = rows.length;
    deleted += count;
  } while (selected === BATCH_SIZE);
  logger.info("Pruned account audit rows", { deleted });
}
