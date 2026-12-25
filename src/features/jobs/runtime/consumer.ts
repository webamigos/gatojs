import type { Logger } from "@gatojs/observability";
import { trace, type Tracer } from "@opentelemetry/api";
import { UnrecoverableError, Worker } from "bullmq";
import {
  parseEnvelope,
  type EnqueueJob,
  type JobEnvelope,
  type JobRegistry,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { isFinalJobError } from "@/shared/lib/jobs/final-error";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { resolveTimezone } from "@/shared/lib/timezone";
import type { RedisConnection } from "./connection";
import type { FailedReporter } from "./failed-report";
import {
  abortControl,
  createJobContext,
  runUntilAborted,
  type ContextJob,
} from "./job-context";
import { runInJobSpan } from "./job-span";
import { queueNameFor } from "./queue-names";
import {
  attachWorkerListeners,
  closeClient,
  workerClient,
  workerTimingOptions,
} from "./worker-client";

export interface ProcessableJob extends ContextJob {
  data: unknown;
  repeatJobKey?: string;
}

export type JobProcessOutcome = "completed" | "skipped";

export type JobProcessor = (
  job: ProcessableJob,
  token?: string,
  signal?: AbortSignal,
) => Promise<JobProcessOutcome>;

export interface JobOrganization {
  timezone: string | null;
}

export interface JobProcessorOptions {
  registry: Pick<JobRegistry, "job">;
  findOrganization: (organizationId: string) => Promise<JobOrganization | null>;
  enqueueJob: EnqueueJob;
  appTimezone?: string;
  scheduleTimezone?: (scheduleId: string) => string | undefined;
  log?: Logger;
  tracer?: Tracer;
}

const TRACER_NAME = "gatojs-jobs";

interface JobRun {
  job: ProcessableJob;
  registered: RegisteredJob;
  envelope: JobEnvelope;
  payload: Record<string, unknown>;
  timezone: string;
  signal?: AbortSignal;
}

export function toProcessorError(error: unknown): unknown {
  if (isFinalJobError(error)) {
    return new UnrecoverableError((error as Error).message);
  }
  return error;
}

export function findOrganization(
  organizationId: string,
): Promise<JobOrganization | null> {
  return prisma.organization.findUnique({
    where: { id: organizationId },
    select: { timezone: true },
  });
}

export function createJobProcessor(options: JobProcessorOptions): JobProcessor {
  const log = options.log ?? logger;
  const tracer = options.tracer ?? trace.getTracer(TRACER_NAME);

  async function runHandler(run: JobRun): Promise<void> {
    const control = abortControl({
      job: run.job.name,
      timeoutMs: run.registered.definition.timeoutMs,
      external: run.signal,
    });
    const ctx = createJobContext({
      job: run.job,
      envelope: run.envelope,
      timezone: run.timezone,
      log,
      enqueueJob: options.enqueueJob,
      signal: control.signal,
    });
    try {
      await runInJobScope(() =>
        runUntilAborted(control.signal, () =>
          run.registered.definition.run(run.payload, ctx),
        ),
      );
    } finally {
      control.dispose();
    }
  }

  function runInScope(run: JobRun): Promise<void> {
    const { organizationId } = run.envelope;
    return organizationId === null
      ? runHandler(run)
      : runInOrganizationScope(organizationId, () => runHandler(run));
  }

  function registeredJob(job: ProcessableJob): RegisteredJob {
    const registered = options.registry.job(job.name);
    if (registered === undefined) {
      log.error("no handler for job", { job: job.name, jobId: job.id });
      throw new UnrecoverableError(`no handler for ${job.name}`);
    }
    return registered;
  }

  function scheduleTimezoneOf(job: ProcessableJob): string | undefined {
    return job.repeatJobKey === undefined
      ? undefined
      : options.scheduleTimezone?.(job.repeatJobKey);
  }

  async function processJob(
    job: ProcessableJob,
    signal?: AbortSignal,
  ): Promise<JobProcessOutcome> {
    const registered = registeredJob(job);
    const { envelope, payload } = parseEnvelope(registered, job.data);
    const { organizationId } = envelope;
    const organization =
      organizationId === null
        ? null
        : await options.findOrganization(organizationId);
    if (organizationId !== null && organization === null) {
      log.info("organization gone, job skipped", {
        job: job.name,
        jobId: job.id,
        organizationId,
      });
      return "skipped";
    }
    const timezone = resolveTimezone(
      organization === null ? scheduleTimezoneOf(job) : organization.timezone,
      options.appTimezone,
    );
    const run: JobRun = {
      job,
      registered,
      envelope,
      payload,
      timezone,
      signal,
    };
    const span = {
      job: job.name,
      jobId: job.id,
      attempt: job.attemptsMade + 1,
      organizationId,
      trace: envelope.trace,
    };
    await runInJobSpan(tracer, span, () => runInScope(run));
    return "completed";
  }

  return async (job, _token, signal) => {
    try {
      return await processJob(job, signal);
    } catch (error) {
      throw toProcessorError(error);
    }
  };
}

export interface JobWorker {
  readonly job: string;
  run(): void;
  close(force?: boolean): Promise<void>;
  cancelAllJobs(reason?: string): void;
}

export interface JobWorkersOptions {
  jobs: readonly RegisteredJob[];
  processor: JobProcessor;
  connection: RedisConnection;
  prefix: string;
  concurrency: Readonly<Record<string, number>>;
  reporter?: Pick<FailedReporter, "report">;
  lockDurationMs?: number;
  stalledIntervalMs?: number;
  log?: Logger;
}

async function createJobWorker(
  job: RegisteredJob,
  options: JobWorkersOptions,
): Promise<JobWorker> {
  const queueName = queueNameFor(job.name);
  const client = await workerClient({
    connection: options.connection,
    queueName,
    prefix: options.prefix,
    globalConcurrency: job.definition.globalConcurrency,
  });
  const { processor } = options;
  const worker = new Worker(
    queueName,
    (bullJob, token, signal) => processor(bullJob, token, signal),
    {
      connection: client,
      prefix: options.prefix,
      autorun: false,
      maxStalledCount: 1,
      concurrency: options.concurrency[job.name] ?? 1,
      ...workerTimingOptions(
        options.lockDurationMs ?? job.definition.lockDurationMs,
        options.stalledIntervalMs,
      ),
    },
  );
  const logError = attachWorkerListeners(worker, {
    job: job.name,
    log: options.log ?? logger,
    reporter: options.reporter,
  });
  return {
    job: job.name,
    run: () => {
      worker.run().catch(logError);
    },
    close: async (force) => {
      await worker.close(force);
      await closeClient(client);
    },
    cancelAllJobs: (reason) => worker.cancelAllJobs(reason),
  };
}

export function createJobWorkers(
  options: JobWorkersOptions,
): Promise<JobWorker[]> {
  return Promise.all(options.jobs.map((job) => createJobWorker(job, options)));
}
