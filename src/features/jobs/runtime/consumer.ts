import type { Logger } from "@gatojs/observability";
import { trace, type Tracer } from "@opentelemetry/api";
import { UnrecoverableError, Worker } from "bullmq";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import {
  JobFailure,
  JobPayloadMismatchError,
  parseEnvelope,
  type EnqueueJob,
  type JobEnvelope,
  type JobRegistry,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";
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
}

export type JobProcessOutcome = "completed" | "skipped";

export type JobProcessor = (
  job: ProcessableJob,
  token?: string,
  signal?: AbortSignal,
) => Promise<JobProcessOutcome>;

export interface JobProcessorOptions {
  registry: Pick<JobRegistry, "job">;
  organizationExists: (organizationId: string) => Promise<boolean>;
  enqueueJob: EnqueueJob;
  timezone: string;
  log?: Logger;
  tracer?: Tracer;
}

const TRACER_NAME = "gatojs-jobs";

interface JobRun {
  job: ProcessableJob;
  registered: RegisteredJob;
  envelope: JobEnvelope;
  payload: Record<string, unknown>;
  signal?: AbortSignal;
}

export function toProcessorError(error: unknown): unknown {
  if (
    ((error instanceof JobFailure || error instanceof ServiceCallError) &&
      !error.retryable) ||
    error instanceof ServiceRequestError ||
    error instanceof DomainError ||
    error instanceof JobPayloadMismatchError
  ) {
    return new UnrecoverableError(error.message);
  }
  return error;
}

export async function organizationExists(
  organizationId: string,
): Promise<boolean> {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  return organization !== null;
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
      timezone: options.timezone,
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

  async function organizationGone(run: JobRun): Promise<boolean> {
    const { organizationId } = run.envelope;
    if (
      organizationId === null ||
      (await options.organizationExists(organizationId))
    ) {
      return false;
    }
    log.info("organization gone, job skipped", {
      job: run.job.name,
      jobId: run.job.id,
      organizationId,
    });
    return true;
  }

  async function processJob(
    job: ProcessableJob,
    signal?: AbortSignal,
  ): Promise<JobProcessOutcome> {
    const registered = registeredJob(job);
    const { envelope, payload } = parseEnvelope(registered, job.data);
    const run: JobRun = { job, registered, envelope, payload, signal };
    if (await organizationGone(run)) {
      return "skipped";
    }
    const span = {
      job: job.name,
      jobId: job.id,
      attempt: job.attemptsMade + 1,
      organizationId: envelope.organizationId,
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
