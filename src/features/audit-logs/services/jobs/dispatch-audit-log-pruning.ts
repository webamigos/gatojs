import type { JobContext, JobScope } from "@/shared/lib/jobs";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { prisma } from "@/shared/lib/prisma";

export async function dispatchAuditLogPruning(
  payload: { olderThanDays: number },
  ctx: JobContext<JobScope>,
): Promise<void> {
  const organizations = await prisma.organization.findMany({
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  for (const { id } of organizations) {
    ctx.signal.throwIfAborted();
    await enqueueJob(
      { organizationId: id, actorUserId: null, serviceMode: false },
      "audit-logs.prune",
      { olderThanDays: payload.olderThanDays },
    );
  }
  await enqueueJob(
    { organizationId: null, actorUserId: null, serviceMode: false },
    "audit-logs.prune-accounts",
    { olderThanDays: payload.olderThanDays },
  );
}
