import type { Logger } from "@gatojs/observability";
import { Queue, type Worker } from "bullmq";
import type { Redis } from "ioredis";
import {
  redisClient,
  throttledErrorLogger,
  type RedisConnection,
} from "./connection";
import { isFinalFailure, type FailedReporter } from "./failed-report";

async function applyGlobalConcurrency(
  queueName: string,
  client: Redis,
  prefix: string,
  globalConcurrency: number,
): Promise<void> {
  const queue = new Queue(queueName, { connection: client, prefix });
  try {
    await queue.setGlobalConcurrency(globalConcurrency);
  } finally {
    await queue.close();
  }
}

export async function closeClient(client: Redis): Promise<void> {
  if (client.status === "end") {
    return;
  }
  if (client.status === "wait") {
    client.disconnect();
    return;
  }
  await client.quit();
}

export async function workerClient(input: {
  connection: RedisConnection;
  queueName: string;
  prefix: string;
  globalConcurrency?: number;
}): Promise<Redis> {
  const client = redisClient(input.connection);
  if (input.globalConcurrency === undefined) {
    return client;
  }
  try {
    await applyGlobalConcurrency(
      input.queueName,
      client,
      input.prefix,
      input.globalConcurrency,
    );
    return client;
  } catch (error) {
    await closeClient(client);
    throw error;
  }
}

export function workerTimingOptions(
  lockDurationMs: number | undefined,
  stalledIntervalMs: number | undefined,
): { lockDuration?: number; stalledInterval?: number } {
  return {
    ...(lockDurationMs === undefined ? {} : { lockDuration: lockDurationMs }),
    ...(stalledIntervalMs === undefined
      ? {}
      : { stalledInterval: stalledIntervalMs }),
  };
}

export function attachWorkerListeners(
  worker: Worker,
  options: {
    job: string;
    log: Logger;
    reporter?: Pick<FailedReporter, "report">;
  },
): (error: Error) => void {
  const { job, log, reporter } = options;
  const logError = throttledErrorLogger((message, attributes) =>
    log.error(message, { ...attributes, job }),
  );
  worker.on("error", logError);
  worker.on("failed", (failed) => {
    if (
      reporter !== undefined &&
      failed !== undefined &&
      isFinalFailure(failed)
    ) {
      void reporter.report(failed);
    }
  });
  return logError;
}
