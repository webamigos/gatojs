import type { Logger } from "@gatojs/observability";
import { emitEvent, type OrganizationEventOrigin } from "@/shared/lib/events";
import {
  envelopeSchema,
  runAsJobsFailedDelivery,
  type JobEnvelope,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { JOBS_FAILED_REASON_MAX_LENGTH } from "../events";

export const FAILED_SWEEP_INTERVAL_MS = 300_000;
export const FAILED_SWEEP_PAGE_SIZE = 100;
export const FAILED_REPORT_SHUTDOWN_WAIT_MS = 5000;

export interface FailedJob {
  id?: string;
  name: string;
  data: unknown;
  attemptsMade: number;
  failedReason?: string;
  finishedOn?: number;
  updateData(data: unknown): Promise<unknown>;
}

export interface FailedJobSource {
  getFailed(start: number, end: number): Promise<FailedJob[]>;
}

export interface JobsFailedPayload {
  job: string;
  jobId: string;
  attempts: number;
  reason: string;
}

export type EmitJobsFailed = (
  origin: OrganizationEventOrigin,
  payload: JobsFailedPayload,
) => Promise<unknown>;

export const emitJobsFailed: EmitJobsFailed = (origin, payload) =>
  runAsJobsFailedDelivery(() => emitEvent(origin, "jobs.failed", payload));

export function isFinalFailure(job: Pick<FailedJob, "finishedOn">): boolean {
  return typeof job.finishedOn === "number" && job.finishedOn > 0;
}

export interface FailedReporter {
  report(job: FailedJob): Promise<boolean>;
  sweep(sources: readonly FailedJobSource[]): Promise<number>;
  waitForInFlight(timeoutMs: number): Promise<void>;
}

interface ReportableJob {
  id: string;
  envelope: JobEnvelope & { organizationId: string };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reportable(job: FailedJob): ReportableJob | undefined {
  const parsed = envelopeSchema.safeParse(job.data);
  if (job.id === undefined || !parsed.success) {
    return undefined;
  }
  const envelope = parsed.data;
  const { organizationId } = envelope;
  if (
    organizationId === null ||
    envelope.cause === "jobs.failed" ||
    envelope.failedReportedAt !== null
  ) {
    return undefined;
  }
  return { id: job.id, envelope: { ...envelope, organizationId } };
}

function failedPayload(job: FailedJob, jobId: string): JobsFailedPayload {
  return {
    job: job.name,
    jobId,
    attempts: job.attemptsMade,
    reason: (job.failedReason ?? "").slice(0, JOBS_FAILED_REASON_MAX_LENGTH),
  };
}

export function createFailedReporter(
  options: { emit?: EmitJobsFailed; now?: () => Date; log?: Logger } = {},
): FailedReporter {
  const emit = options.emit ?? emitJobsFailed;
  const now = options.now ?? (() => new Date());
  const log = options.log ?? logger;
  const inFlight = new Map<string, Promise<boolean>>();

  async function emitted(job: FailedJob, target: ReportableJob) {
    const { envelope } = target;
    try {
      await emit(
        {
          organizationId: envelope.organizationId,
          actorUserId: envelope.actorUserId,
          serviceMode: envelope.serviceMode,
        },
        failedPayload(job, target.id),
      );
      return true;
    } catch (error) {
      log.error("jobs.failed could not be emitted", {
        job: job.name,
        jobId: target.id,
        error: errorMessage(error),
      });
      return false;
    }
  }

  async function stamp(job: FailedJob, target: ReportableJob): Promise<void> {
    try {
      await job.updateData({
        ...target.envelope,
        failedReportedAt: now().toISOString(),
      });
    } catch (error) {
      log.error("failed job report could not be stamped", {
        job: job.name,
        jobId: target.id,
        error: errorMessage(error),
      });
    }
  }

  async function reportOnce(
    job: FailedJob,
    target: ReportableJob,
  ): Promise<boolean> {
    if (!(await emitted(job, target))) {
      return false;
    }
    await stamp(job, target);
    return true;
  }

  async function report(job: FailedJob): Promise<boolean> {
    const target = reportable(job);
    if (target === undefined || inFlight.has(target.id)) {
      return false;
    }
    const running = reportOnce(job, target);
    inFlight.set(target.id, running);
    try {
      return await running;
    } finally {
      inFlight.delete(target.id);
    }
  }

  async function reportPage(jobs: readonly FailedJob[]): Promise<number> {
    let reported = 0;
    for (const job of jobs) {
      if (await report(job)) {
        reported += 1;
      }
    }
    return reported;
  }

  async function sweepSource(source: FailedJobSource): Promise<number> {
    let reported = 0;
    for (let start = 0; ; start += FAILED_SWEEP_PAGE_SIZE) {
      const page = await source.getFailed(
        start,
        start + FAILED_SWEEP_PAGE_SIZE - 1,
      );
      reported += await reportPage(page);
      if (page.length < FAILED_SWEEP_PAGE_SIZE) {
        return reported;
      }
    }
  }

  async function sweep(sources: readonly FailedJobSource[]): Promise<number> {
    let reported = 0;
    for (const source of sources) {
      reported += await sweepSource(source);
    }
    return reported;
  }

  async function waitForInFlight(timeoutMs: number): Promise<void> {
    if (inFlight.size === 0) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([Promise.allSettled(inFlight.values()), timeout]);
    clearTimeout(timer);
  }

  return { report, sweep, waitForInFlight };
}

export function startFailedSweep(
  reporter: FailedReporter,
  sources: readonly FailedJobSource[],
  options: { intervalMs?: number; log?: Logger } = {},
): { stop(): void } {
  const log = options.log ?? logger;
  const runSweep = () => {
    reporter.sweep(sources).then(
      (reported) => {
        if (reported > 0) {
          log.info("failed job sweep reported jobs", { reported });
        }
      },
      (error: unknown) => {
        log.error("failed job sweep failed", { error: errorMessage(error) });
      },
    );
  };
  runSweep();
  const interval = setInterval(
    runSweep,
    options.intervalMs ?? FAILED_SWEEP_INTERVAL_MS,
  );
  return { stop: () => clearInterval(interval) };
}
