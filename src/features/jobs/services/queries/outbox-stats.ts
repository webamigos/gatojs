import { readOutboxCounters } from "../../outbox/stats";

const MS_PER_SECOND = 1000;

export interface OutboxStats {
  pendingCount: number;
  oldestPendingSeconds: number | null;
  failingDispatchCount: number;
  unknownJobCount: number;
}

export async function readOutboxStats(input: {
  now: Date;
  knownJobs: readonly string[];
}): Promise<OutboxStats> {
  const counters = await readOutboxCounters(input.knownJobs);
  const oldest = counters.oldestPendingCreatedAt;
  return {
    pendingCount: counters.pendingCount,
    oldestPendingSeconds:
      oldest === null
        ? null
        : Math.floor((input.now.getTime() - oldest.getTime()) / MS_PER_SECOND),
    failingDispatchCount: counters.failingDispatchCount,
    unknownJobCount: counters.unknownJobCount,
  };
}
