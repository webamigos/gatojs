import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

export const FAILING_DISPATCH_ATTEMPTS = 10;

export interface OutboxCounters {
  pendingCount: number;
  oldestPendingCreatedAt: Date | null;
  failingDispatchCount: number;
  unknownJobCount: number;
}

export function readOutboxCounters(
  knownJobs: readonly string[],
): Promise<OutboxCounters> {
  return withoutTenantScope("jobs admin outbox stats", async () => {
    const pending = { dispatchedAt: null };
    const [aggregate, failingDispatchCount, unknownJobCount] =
      await Promise.all([
        prisma.jobOutbox.aggregate({
          where: pending,
          _count: { _all: true },
          _min: { createdAt: true },
        }),
        prisma.jobOutbox.count({
          where: {
            ...pending,
            dispatchAttempts: { gte: FAILING_DISPATCH_ATTEMPTS },
          },
        }),
        prisma.jobOutbox.count({
          where: { ...pending, job: { notIn: [...knownJobs] } },
        }),
      ]);
    return {
      pendingCount: aggregate._count._all,
      oldestPendingCreatedAt: aggregate._min.createdAt,
      failingDispatchCount,
      unknownJobCount,
    };
  });
}
