import { randomUUID } from "node:crypto";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { logger } from "@/shared/lib/logger";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import type {
  JobContext,
  JobEnqueueOptions,
  JobEnqueueResult,
  JobScope,
} from "./define-jobs";
import { runInJobScope } from "./job-scope";
import { createJobEnqueuer, type EnqueueJob } from "./enqueue";
import { parseEnvelope, type JobEnvelope } from "./envelope";
import type { JobRegistry, RegisteredJob } from "./registry";
import {
  JobFailure,
  JobPayloadError,
  type JobOutboxEntry,
  type JobRuntime,
} from "./runtime";

export interface MemoryJobRun {
  job: string;
  jobId: string;
  status: "completed" | "failed";
  attempts: number;
  error: unknown;
}

export interface MemoryJobRuntime extends JobRuntime {
  readonly entries: readonly JobOutboxEntry[];
  drain(): Promise<readonly MemoryJobRun[]>;
}

interface PendingJob {
  entry: JobOutboxEntry;
  outboxId: string;
  enqueuedAt: Date;
}

interface ParsedJob {
  job: RegisteredJob;
  envelope: JobEnvelope;
  payload: Record<string, unknown>;
}

interface AttemptSettings {
  jobId: string;
  timezone: string;
  enqueuedAt: Date;
  maxAttempts: number;
  enqueueJob: EnqueueJob;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_TIMEZONE = "UTC";

function organizationField(
  organizationId: string | null | undefined,
): { organizationId: string } | Record<string, never> {
  return typeof organizationId === "string" ? { organizationId } : {};
}

function parseEntry(registry: JobRegistry, entry: JobOutboxEntry): ParsedJob {
  const job = registry.job(entry.job);
  if (job === undefined) {
    throw new JobPayloadError(`unknown job ${entry.job}`, "unknown-job");
  }
  const roundTripped: unknown = JSON.parse(JSON.stringify(entry.envelope));
  return { job, ...parseEnvelope(job, roundTripped) };
}

function attemptContext(
  { envelope }: ParsedJob,
  settings: AttemptSettings,
  attempt: number,
): JobContext<JobScope> {
  const origin = {
    organizationId: envelope.organizationId,
    actorUserId: envelope.actorUserId,
    serviceMode: envelope.serviceMode,
  };
  return Object.freeze({
    ...organizationField(envelope.organizationId),
    actorUserId: envelope.actorUserId,
    serviceMode: envelope.serviceMode,
    timezone: settings.timezone,
    enqueuedAt: settings.enqueuedAt,
    jobId: settings.jobId,
    attempt,
    maxAttempts: settings.maxAttempts,
    signal: new AbortController().signal,
    log: logger,
    progress: async () => undefined,
    enqueue: (name: string, payload: unknown, options?: JobEnqueueOptions) =>
      settings.enqueueJob(origin, name, payload, options),
  }) as JobContext<JobScope>;
}

async function runHandler(
  parsed: ParsedJob,
  ctx: JobContext<JobScope>,
): Promise<void> {
  const run = () =>
    runInJobScope(async () => {
      await parsed.job.definition.run(parsed.payload, ctx);
    });
  const { organizationId } = parsed.envelope;
  if (organizationId === null) {
    await run();
    return;
  }
  await runInOrganizationScope(organizationId, run);
}

function stopsRetrying(error: unknown): boolean {
  return (
    error instanceof ServiceRequestError ||
    ((error instanceof JobFailure || error instanceof ServiceCallError) &&
      !error.retryable)
  );
}

async function runAttempts(
  parsed: ParsedJob,
  settings: AttemptSettings,
): Promise<Pick<MemoryJobRun, "status" | "attempts" | "error">> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= settings.maxAttempts; attempt += 1) {
    try {
      await runHandler(parsed, attemptContext(parsed, settings, attempt));
      return { status: "completed", attempts: attempt, error: null };
    } catch (error) {
      lastError = error;
      if (stopsRetrying(error)) {
        return { status: "failed", attempts: attempt, error };
      }
    }
  }
  return { status: "failed", attempts: settings.maxAttempts, error: lastError };
}

export function createMemoryJobRuntime(options: {
  registry: JobRegistry;
  timezone?: string;
}): MemoryJobRuntime {
  const { registry } = options;
  const timezone = options.timezone ?? DEFAULT_TIMEZONE;
  const entries: JobOutboxEntry[] = [];
  const pending: PendingJob[] = [];
  const outboxIdsByKeyHash = new Map<string, string>();

  async function enqueue(entry: JobOutboxEntry): Promise<JobEnqueueResult> {
    const existing =
      entry.keyHash === null
        ? undefined
        : outboxIdsByKeyHash.get(entry.keyHash);
    if (existing !== undefined) {
      return { outboxId: existing, duplicate: true };
    }
    const outboxId = randomUUID();
    if (entry.keyHash !== null) {
      outboxIdsByKeyHash.set(entry.keyHash, outboxId);
    }
    entries.push(entry);
    pending.push({ entry, outboxId, enqueuedAt: new Date() });
    return { outboxId, duplicate: false };
  }

  const runtime: MemoryJobRuntime = { via: "direct", entries, enqueue, drain };
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });

  async function runPending({
    entry,
    outboxId,
    enqueuedAt,
  }: PendingJob): Promise<MemoryJobRun> {
    const jobId = entry.keyHash ?? outboxId;
    let parsed: ParsedJob;
    try {
      parsed = parseEntry(registry, entry);
    } catch (error) {
      return { job: entry.job, jobId, status: "failed", attempts: 0, error };
    }
    const maxAttempts = parsed.job.definition.attempts ?? DEFAULT_ATTEMPTS;
    const outcome = await runAttempts(parsed, {
      jobId,
      timezone,
      enqueuedAt,
      maxAttempts,
      enqueueJob,
    });
    return { job: entry.job, jobId, ...outcome };
  }

  async function drain(): Promise<readonly MemoryJobRun[]> {
    const runs: MemoryJobRun[] = [];
    for (let next = pending.shift(); next; next = pending.shift()) {
      runs.push(await runPending(next));
    }
    return runs;
  }

  return runtime;
}

export function createTestJobContext(
  options: {
    organizationId?: string;
    actorUserId?: string | null;
    serviceMode?: boolean;
    timezone?: string;
    enqueuedAt?: Date;
  } = {},
): JobContext<JobScope> & {
  readonly enqueued: readonly {
    name: string;
    payload: unknown;
    options: JobEnqueueOptions | undefined;
  }[];
  readonly stages: readonly string[];
} {
  const enqueued: {
    name: string;
    payload: unknown;
    options: JobEnqueueOptions | undefined;
  }[] = [];
  const stages: string[] = [];
  return Object.freeze({
    ...organizationField(options.organizationId),
    actorUserId: options.actorUserId ?? null,
    serviceMode: options.serviceMode ?? false,
    timezone: options.timezone ?? DEFAULT_TIMEZONE,
    enqueuedAt: options.enqueuedAt ?? new Date(),
    jobId: "test-job",
    attempt: 1,
    maxAttempts: 1,
    signal: new AbortController().signal,
    log: logger,
    enqueued,
    stages,
    progress: async (stage: string) => {
      stages.push(stage);
    },
    enqueue: async (
      name: string,
      payload: unknown,
      enqueueOptions?: JobEnqueueOptions,
    ) => {
      enqueued.push({ name, payload, options: enqueueOptions });
      return { outboxId: `test-outbox-${enqueued.length}`, duplicate: false };
    },
  }) as JobContext<JobScope> & {
    readonly enqueued: typeof enqueued;
    readonly stages: typeof stages;
  };
}
