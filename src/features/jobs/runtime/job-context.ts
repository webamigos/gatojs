import type { Logger } from "@gatojs/observability";
import {
  JobTimeoutError,
  type EnqueueJob,
  type JobContext,
  type JobEnvelope,
  type JobScope,
} from "@/shared/lib/jobs";

export interface ContextJob {
  id?: string;
  name: string;
  attemptsMade: number;
  opts: { attempts?: number };
  timestamp?: number;
  updateProgress(progress: { stage: string }): Promise<unknown>;
}

export interface JobContextInput {
  job: ContextJob;
  envelope: JobEnvelope;
  timezone: string;
  log: Logger;
  enqueueJob: EnqueueJob;
  signal: AbortSignal;
}

export interface AbortControl {
  signal: AbortSignal;
  dispose(): void;
}

const DEFAULT_MAX_ATTEMPTS = 3;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function bindLogger(
  log: Logger,
  bound: Record<string, unknown>,
): Logger {
  const method =
    (level: keyof Logger) =>
    (message: string, attributes?: Record<string, unknown>) =>
      log[level](message, { ...attributes, ...bound });
  return {
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
  };
}

export function abortControl(input: {
  job: string;
  timeoutMs?: number;
  external?: AbortSignal;
}): AbortControl {
  const controller = new AbortController();
  const { job, timeoutMs, external } = input;
  const timer =
    timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          controller.abort(
            new JobTimeoutError(`${job} timed out after ${timeoutMs} ms`),
          );
        }, timeoutMs);
  const forward = () => {
    const reason: unknown = external?.reason;
    controller.abort(
      reason instanceof Error ? reason : new Error(String(reason)),
    );
  };
  if (external?.aborted === true) {
    forward();
  }
  external?.addEventListener("abort", forward, { once: true });
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", forward);
    },
  };
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
    }
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

export async function runUntilAborted(
  signal: AbortSignal,
  work: () => unknown,
): Promise<void> {
  // WHY: the abort goes first so an already aborted signal beats a handler that settles at once.
  const aborted = rejectOnAbort(signal);
  await Promise.race([aborted, work()]);
}

export function createJobContext(input: JobContextInput): JobContext<JobScope> {
  const { job, envelope } = input;
  const { organizationId, actorUserId, serviceMode } = envelope;
  const attempt = job.attemptsMade + 1;
  const organization = organizationId === null ? {} : { organizationId };
  const log = bindLogger(input.log, {
    job: job.name,
    jobId: job.id,
    ...organization,
    attempt,
  });
  return Object.freeze({
    ...organization,
    actorUserId,
    serviceMode,
    timezone: input.timezone,
    enqueuedAt: new Date(job.timestamp ?? Date.now()),
    jobId: job.id ?? "",
    attempt,
    maxAttempts: job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS,
    signal: input.signal,
    log,
    progress: async (stage: string) => {
      try {
        await job.updateProgress({ stage });
      } catch (error) {
        log.warn("job progress could not be saved", {
          stage,
          error: errorMessage(error),
        });
      }
    },
    enqueue: (name, payload, enqueueOptions) =>
      input.enqueueJob(
        { organizationId, actorUserId, serviceMode },
        name,
        payload,
        enqueueOptions,
      ),
  } satisfies JobContext<JobScope>);
}
