import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

export const OUTBOX_RETENTION_DAYS = 7;
export const OUTBOX_PRUNE_BATCH_SIZE = 5000;

const DAY_MS = 24 * 60 * 60 * 1000;

function deleteBatch(cutoff: Date, batchSize: number): Promise<number> {
  return prisma.$executeRaw`
    DELETE FROM job_outbox
     WHERE id IN (
       SELECT id FROM job_outbox
        WHERE dispatched_at IS NOT NULL AND dispatched_at < ${cutoff}
        LIMIT ${batchSize}
     )`;
}

export async function pruneDispatchedOutbox(options: {
  now: Date;
  batchSize?: number;
}): Promise<{ deleted: number }> {
  const batchSize = options.batchSize ?? OUTBOX_PRUNE_BATCH_SIZE;
  const cutoff = new Date(
    options.now.getTime() - OUTBOX_RETENTION_DAYS * DAY_MS,
  );
  return withoutTenantScope("jobs: prune dispatched outbox rows", async () => {
    let deleted = 0;
    let lastBatch = batchSize;
    while (lastBatch === batchSize) {
      lastBatch = await deleteBatch(cutoff, batchSize);
      deleted += lastBatch;
    }
    return { deleted };
  });
}
