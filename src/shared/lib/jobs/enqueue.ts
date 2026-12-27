import { activeTraceContext } from "@gatojs/observability";
import { devtoolsProbe } from "../devtools/probe";
import { currentJobCause } from "./cause";
import type {
  JobEnqueueOptions,
  JobEnqueueResult,
  JobScope,
} from "./define-jobs";
import { buildEnvelope, matchesScope } from "./envelope";
import { jobKeyHash } from "./job-id";
import type { JobRegistry, RegisteredJob } from "./registry";
import {
  JobOptionsError,
  JobPayloadError,
  JobsUnavailableError,
  type JobOrigin,
  type JobOutboxEntry,
  type JobRuntime,
} from "./runtime";

export interface JobEnqueuerSource {
  registry: () => JobRegistry;
  runtimes: () => readonly JobRuntime[];
}

export type EnqueueJob = (
  origin: JobOrigin,
  name: string,
  payload: unknown,
  options?: JobEnqueueOptions,
) => Promise<JobEnqueueResult>;

function isNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function assertValidOptions(options: JobEnqueueOptions): void {
  const { coalesceKey, delayMs, jobKey } = options;
  if (coalesceKey !== undefined && delayMs !== undefined) {
    throw new JobOptionsError("coalesceKey cannot be combined with delayMs");
  }
  if (delayMs !== undefined && !isNonNegativeInteger(delayMs)) {
    throw new JobOptionsError("delayMs must be a non-negative integer");
  }
  if (jobKey === "" || coalesceKey === "") {
    throw new JobOptionsError("jobKey and coalesceKey must not be empty");
  }
}

function scopeMismatchMessage(name: string, scope: JobScope): string {
  return scope === "organization"
    ? `${name} is an organization job and needs an organization origin`
    : `${name} is a system job and needs a system origin`;
}

function resolveJob(
  registry: JobRegistry,
  name: string,
  origin: JobOrigin,
): RegisteredJob {
  const job = registry.job(name);
  if (job === undefined) {
    throw new JobPayloadError(`unknown job ${name}`, "unknown-job");
  }
  const { scope } = job.definition;
  if (!matchesScope(scope, origin.organizationId)) {
    throw new JobPayloadError(
      scopeMismatchMessage(name, scope),
      "scope-mismatch",
    );
  }
  return job;
}

function parsePayload(
  job: RegisteredJob,
  payload: unknown,
): Record<string, unknown> {
  const parsed = job.definition.payload.safeParse(payload);
  if (!parsed.success) {
    throw new JobPayloadError(`payload does not match ${job.name}`);
  }
  return parsed.data;
}

function hashedKey(
  name: string,
  organizationId: string | null,
  key: string | undefined,
): string | null {
  return key ? jobKeyHash(name, organizationId, key) : null;
}

function outboxEntry(
  origin: JobOrigin,
  name: string,
  payload: Record<string, unknown>,
  options: JobEnqueueOptions,
): JobOutboxEntry {
  const envelope = buildEnvelope(origin, payload, {
    trace: activeTraceContext(),
    cause: currentJobCause(),
  });
  const { organizationId } = origin;
  return {
    job: name,
    organizationId,
    envelope,
    keyHash: hashedKey(name, organizationId, options.jobKey),
    coalesceKey: hashedKey(name, organizationId, options.coalesceKey),
    traceparent: envelope.trace?.traceparent ?? null,
    delayMs: options.delayMs ?? 0,
  };
}

export function createJobEnqueuer(source: JobEnqueuerSource): EnqueueJob {
  return async (origin, name, payload, options = {}) => {
    assertValidOptions(options);
    const job = resolveJob(source.registry(), name, origin);
    const parsedPayload = parsePayload(job, payload);
    const [runtime] = source.runtimes();
    if (runtime === undefined) {
      throw new JobsUnavailableError();
    }
    const entry = outboxEntry(origin, name, parsedPayload, options);
    const result = await runtime.enqueue(entry, { tx: options.tx });
    devtoolsProbe.record("jobs.enqueue", () => ({
      job: name,
      organizationId: origin.organizationId,
      via: runtime.via ?? "outbox",
      deduplicationId: options.jobKey ?? null,
    }));
    return result;
  };
}
