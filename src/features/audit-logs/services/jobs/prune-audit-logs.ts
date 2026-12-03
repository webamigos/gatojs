import type { JobContext, JobScope } from "@/shared/lib/jobs";
import { trackAudit } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";

const BATCH_SIZE = 5000;

function cutoffFor(enqueuedAt: Date, olderThanDays: number): Date {
  return new Date(
    Date.UTC(
      enqueuedAt.getUTCFullYear(),
      enqueuedAt.getUTCMonth(),
      enqueuedAt.getUTCDate() - olderThanDays,
    ),
  );
}

async function deleteBatch(
  organizationId: string,
  cutoff: Date,
): Promise<{ selected: number; deleted: number }> {
  const rows = await prisma.auditLog.findMany({
    where: { organizationId, createdAt: { lt: cutoff } },
    select: { id: true },
    take: BATCH_SIZE,
    orderBy: { createdAt: "asc" },
  });
  if (rows.length === 0) {
    return { selected: 0, deleted: 0 };
  }
  const { count } = await prisma.auditLog.deleteMany({
    where: { organizationId, id: { in: rows.map((row) => row.id) } },
  });
  return { selected: rows.length, deleted: count };
}

export async function pruneAuditLogs(
  olderThanDays: number,
  ctx: JobContext<JobScope>,
): Promise<void> {
  const { organizationId } = ctx;
  if (organizationId === undefined) {
    throw new Error("audit-logs.prune needs an organization job context");
  }
  const cutoff = cutoffFor(ctx.enqueuedAt, olderThanDays);
  let deleted = 0;
  let selected = BATCH_SIZE;
  while (selected === BATCH_SIZE && !ctx.signal.aborted) {
    const batch = await deleteBatch(organizationId, cutoff);
    selected = batch.selected;
    deleted += batch.deleted;
  }
  if (deleted > 0) {
    await trackAudit({
      organizationId,
      actorUserId: null,
      action: "audit-log.pruned",
      entityType: "audit_log",
      channel: "SYSTEM",
      newData: { deleted, cutoff: cutoff.toISOString(), olderThanDays },
    });
  }
}
