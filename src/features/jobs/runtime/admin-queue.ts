import { Queue, type Job } from "bullmq";
import type { Redis } from "ioredis";
import type { JobEnvelope } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import {
  redisClient,
  throttledErrorLogger,
  type RedisConnection,
} from "./connection";
import { queueNameFor } from "./queue-names";

export interface AdminQueueOptions {
  connection: RedisConnection;
  prefix: string;
}

export interface QueueJobCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

export interface FailedJobRecord {
  job: string;
  jobId: string;
  attemptsMade: number;
  finishedOn: number | null;
  failedReason: string | null;
  organizationId: string | null;
}

export type RetryFailedJobResult =
  | { status: "retried" }
  | { status: "refused"; code: "not-found" | "not-failed" };

async function withQueues<T>(
  options: AdminQueueOptions,
  jobNames: readonly string[],
  work: (queues: Map<string, Queue>) => Promise<T>,
): Promise<T> {
  const client: Redis = redisClient(options.connection);
  client.on(
    "error",
    throttledErrorLogger((message, attributes) =>
      logger.warn(message, attributes),
    ),
  );
  const queues = new Map(
    jobNames.map((job) => [
      job,
      new Queue(queueNameFor(job), {
        connection: client,
        prefix: options.prefix,
      }),
    ]),
  );
  try {
    return await work(queues);
  } finally {
    await Promise.all([...queues.values()].map((queue) => queue.close()));
    client.disconnect();
  }
}

export function queueCounts(
  options: AdminQueueOptions,
  jobNames: readonly string[],
): Promise<Record<string, QueueJobCounts>> {
  return withQueues(options, jobNames, async (queues) => {
    const entries = await Promise.all(
      [...queues].map(async ([job, queue]) => {
        const counts = await queue.getJobCounts(
          "waiting",
          "active",
          "delayed",
          "failed",
          "completed",
        );
        return [
          job,
          {
            waiting: counts.waiting ?? 0,
            active: counts.active ?? 0,
            delayed: counts.delayed ?? 0,
            failed: counts.failed ?? 0,
            completed: counts.completed ?? 0,
          },
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  });
}

function toRecord(job: string, failed: Job): FailedJobRecord {
  const envelope = failed.data as Partial<JobEnvelope> | undefined;
  return {
    job,
    jobId: failed.id ?? "",
    attemptsMade: failed.attemptsMade,
    finishedOn: failed.finishedOn ?? null,
    failedReason: failed.failedReason ?? null,
    organizationId: envelope?.organizationId ?? null,
  };
}

function newestFirst(left: FailedJobRecord, right: FailedJobRecord): number {
  return (right.finishedOn ?? 0) - (left.finishedOn ?? 0);
}

export function listFailedJobs(
  options: AdminQueueOptions,
  jobNames: readonly string[],
  limit: number,
): Promise<FailedJobRecord[]> {
  return withQueues(options, jobNames, async (queues) => {
    const perQueue = await Promise.all(
      [...queues].map(async ([job, queue]) => {
        const failed = await queue.getJobs(["failed"], 0, limit - 1, false);
        return failed.map((entry) => toRecord(job, entry));
      }),
    );
    return perQueue.flat().sort(newestFirst).slice(0, limit);
  });
}

export function retryFailedJob(
  options: AdminQueueOptions,
  job: string,
  jobId: string,
): Promise<RetryFailedJobResult> {
  return withQueues(options, [job], async (queues) => {
    const found = await queues.get(job)?.getJob(jobId);
    if (found === undefined) {
      return { status: "refused", code: "not-found" };
    }
    if ((await found.getState()) !== "failed") {
      return { status: "refused", code: "not-failed" };
    }
    await found.updateData({
      ...(found.data as JobEnvelope),
      failedReportedAt: null,
    });
    await found.retry("failed");
    return { status: "retried" };
  });
}
