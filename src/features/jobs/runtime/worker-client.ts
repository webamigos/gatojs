import { resolveTargetEnv } from "@gatojs/env";
import type { Logger } from "@gatojs/observability";
import { Queue, type Job, type Worker } from "bullmq";
import type { Redis } from "ioredis";
import {
  redisClient,
  throttledErrorLogger,
  type RedisConnection,
} from "./connection";
import { envelopeSchema } from "@/shared/lib/jobs";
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

// WHY: an error message can hold personal data, so only the developer's own terminal gets it.
function errorAttributes(error: Error): { error: string; err?: Error } {
  return resolveTargetEnv(process.env) === "local"
    ? { error: error.name, err: error }
    : { error: error.name };
}

function logFailedAttempt(
  log: Logger,
  job: string,
  failed: Job | undefined,
  error: Error,
): void {
  if (failed === undefined) {
    log.warn("job attempt failed", { job, ...errorAttributes(error) });
    return;
  }
  const final = isFinalFailure(failed);
  const envelope = envelopeSchema.safeParse(failed.data);
  const attributes = {
    job,
    jobId: failed.id,
    attempt: failed.attemptsMade,
    final,
    organizationId: envelope.success ? envelope.data.organizationId : null,
    ...errorAttributes(error),
  };
  if (final) {
    log.error("job attempt failed", attributes);
    return;
  }
  log.warn("job attempt failed", attributes);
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
  worker.on("failed", (failed, error) => {
    logFailedAttempt(log, job, failed, error);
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
