import { env } from "@/env";
import { deleteInBatches } from "@/shared/lib/delete-in-batches";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

const DAY_MS = 24 * 60 * 60 * 1000;
const ROWS_PER_DELETE = 5000;
const MAX_CLEANUP_MS = 30_000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export function cleanUpCallLog({
  now,
  retentionDays,
}: {
  now: Date;
  retentionDays: number;
}): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  const stopAt = performance.now() + MAX_CLEANUP_MS;
  return withoutTenantScope("call log: rows past the retention period", () =>
    deleteInBatches(
      (limit) =>
        prisma.apiCallLog.deleteMany({
          where: { createdAt: { lt: cutoff } },
          limit,
        }),
      {
        batchSize: ROWS_PER_DELETE,
        shouldContinue: () => performance.now() < stopAt,
      },
    ),
  );
}

export function createHourlyCleanup(): () => Promise<void> {
  let nextStartAt = 0;

  return async () => {
    const startedAt = performance.now();
    if (startedAt < nextStartAt) {
      return;
    }
    nextStartAt = Number.POSITIVE_INFINITY;
    try {
      await cleanUpCallLog({
        now: new Date(),
        retentionDays: env.CALL_LOG_RETENTION_DAYS,
      });
    } catch (error) {
      logger.warn("[CALL LOG] Cleanup failed", { err: errorNameOf(error) });
    }
    nextStartAt = startedAt + CLEANUP_INTERVAL_MS;
  };
}
