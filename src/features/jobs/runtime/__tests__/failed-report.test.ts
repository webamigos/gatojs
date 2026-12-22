// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventOrigin } from "@/shared/lib/events";
import {
  currentJobCause,
  type JobEnvelope,
  type JobOutboxEntry,
} from "@/shared/lib/jobs";
import {
  createFailedReporter,
  emitJobsFailed,
  FAILED_REPORT_SHUTDOWN_WAIT_MS,
  FAILED_SWEEP_INTERVAL_MS,
  FAILED_SWEEP_PAGE_SIZE,
  isFinalFailure,
  startFailedSweep,
  type EmitJobsFailed,
  type FailedJob,
  type FailedJobSource,
  type JobsFailedPayload,
} from "../failed-report";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

interface DeliveredEvent {
  name: string;
  organizationId: string;
  actorUserId: string | null;
  serviceMode: boolean;
  payload: { jobId: string };
}

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

const delivery = vi.hoisted(() => ({
  causes: [] as Array<string | null>,
  events: [] as unknown[],
  entries: [] as unknown[],
}));

vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const { events } = await import("../../events");
  const cause = await import("@/shared/lib/jobs/cause");
  return {
    gatoConfig: {},
    moduleEvents: [{ module: "jobs", value: events }],
    moduleSubscribers: [
      {
        module: "jobs",
        value: {
          "jobs.failed": [
            {
              id: "jobs.test-observer",
              run: async (event: DeliveredEvent) => {
                delivery.causes.push(cause.currentJobCause());
                delivery.events.push(event);
                const { enqueueJob } = await import("@/shared/lib/jobs");
                await enqueueJob(
                  {
                    organizationId: event.organizationId,
                    actorUserId: event.actorUserId,
                    serviceMode: event.serviceMode,
                  },
                  "jobs.test-notify",
                  { jobId: event.payload.jobId },
                );
              },
            },
            {
              id: "jobs.test-throwing",
              run: () => {
                throw new Error("subscriber failed");
              },
            },
          ],
        },
      },
    ],
    moduleJobs: [
      {
        module: "jobs",
        value: {
          "jobs.test-notify": {
            scope: "organization",
            payload: z.object({ jobId: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleSchedules: [],
    jobRuntimes: [
      {
        enqueue: async (entry: unknown) => {
          delivery.entries.push(entry);
          return { outboxId: "outbox-1", duplicate: false };
        },
      },
    ],
  };
});

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown> | undefined;
}

type RecordingLogger = Logger & { entries: LogEntry[] };

const NOW = new Date("2026-11-29T10:00:00.000Z");
const FINISHED_ON = 1_764_410_000_000;

function recordingLogger(): RecordingLogger {
  const entries: LogEntry[] = [];
  const method =
    (level: LogLevel) =>
    (message: string, attributes?: Record<string, unknown>) => {
      entries.push({ level, message, attributes });
    };
  return {
    entries,
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
  };
}

function errorCount(log: RecordingLogger): number {
  return log.entries.filter((entry) => entry.level === "error").length;
}

function envelope(overrides: Partial<JobEnvelope> = {}): JobEnvelope {
  return {
    v: 1,
    organizationId: "org-a",
    actorUserId: "u1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { n: 1 },
    ...overrides,
  };
}

interface FakeFailedJob {
  job: FailedJob;
  stamps: unknown[];
}

function failedJob(
  overrides: Partial<FailedJob> = {},
  options: {
    order?: string[];
    stampError?: Error;
    keepsStamp?: boolean;
  } = {},
): FakeFailedJob {
  const stamps: unknown[] = [];
  const job: FailedJob = {
    id: "job-1",
    name: "x.y",
    data: envelope(),
    attemptsMade: 3,
    failedReason: "boom",
    finishedOn: FINISHED_ON,
    updateData: async (next) => {
      options.order?.push("stamp");
      if (options.stampError !== undefined) {
        throw options.stampError;
      }
      stamps.push(next);
      if (options.keepsStamp === true) {
        job.data = next;
      }
    },
    ...overrides,
  };
  return { job, stamps };
}

function recordingEmit(
  behaviour: () => Promise<void> = async () => undefined,
  order?: string[],
) {
  const calls: Array<[EventOrigin, JobsFailedPayload]> = [];
  const emit: EmitJobsFailed = async (origin, payload) => {
    calls.push([origin, payload]);
    order?.push("emit:start");
    await behaviour();
    order?.push("emit:end");
  };
  return { emit, calls };
}

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function pagedSource(jobs: readonly FailedJob[]) {
  const calls: Array<[number, number]> = [];
  const source: FailedJobSource = {
    getFailed: async (start, end) => {
      calls.push([start, end]);
      return jobs.slice(start, end + 1);
    },
  };
  return { source, calls };
}

function setup(emitter: ReturnType<typeof recordingEmit> = recordingEmit()) {
  const log = recordingLogger();
  const reporter = createFailedReporter({
    emit: emitter.emit,
    now: () => NOW,
    log,
  });
  return { reporter, log, calls: emitter.calls };
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 10; tick += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("failed-report constants", () => {
  it("sweeps every 5 minutes in pages of 100 and waits 5 seconds on shutdown", () => {
    expect(FAILED_SWEEP_INTERVAL_MS).toBe(300_000);
    expect(FAILED_SWEEP_PAGE_SIZE).toBe(100);
    expect(FAILED_REPORT_SHUTDOWN_WAIT_MS).toBe(5000);
  });
});

describe("isFinalFailure", () => {
  it("is true for a job with a finishedOn timestamp", () => {
    expect(isFinalFailure({ finishedOn: FINISHED_ON })).toBe(true);
  });

  it("is false for a job that will be retried (no finishedOn)", () => {
    expect(isFinalFailure({})).toBe(false);
    expect(isFinalFailure({ finishedOn: undefined })).toBe(false);
  });

  it("is false for a zero finishedOn", () => {
    expect(isFinalFailure({ finishedOn: 0 })).toBe(false);
  });

  it("is true for finishedOn 1", () => {
    expect(isFinalFailure({ finishedOn: 1 })).toBe(true);
  });
});

describe("createFailedReporter: report", () => {
  it("emits one jobs.failed with the envelope origin and stamps failedReportedAt", async () => {
    const { reporter, calls } = setup();
    const { job, stamps } = failedJob();

    const reported = await reporter.report(job);

    expect(reported).toBe(true);
    expect(calls).toStrictEqual([
      [
        { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
        { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" },
      ],
    ]);
    expect(stamps).toStrictEqual([
      {
        v: 1,
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        cause: null,
        trace: null,
        failedReportedAt: "2026-11-29T10:00:00.000Z",
        payload: { n: 1 },
      },
    ]);
  });

  it("takes actor and service mode from the envelope", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({
      id: "job-9",
      name: "x.z",
      attemptsMade: 1,
      failedReason: "nope",
      data: envelope({
        organizationId: "org-b",
        actorUserId: "u9",
        serviceMode: true,
      }),
    });

    await reporter.report(job);

    expect(calls).toStrictEqual([
      [
        { organizationId: "org-b", actorUserId: "u9", serviceMode: true },
        { job: "x.z", jobId: "job-9", attempts: 1, reason: "nope" },
      ],
    ]);
  });

  it("cuts the reason to exactly 500 characters", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({ failedReason: `${"r".repeat(500)}TAIL` });

    await reporter.report(job);

    expect(calls[0]?.[1].reason).toBe("r".repeat(500));
  });

  it("keeps a reason of exactly 500 characters", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({ failedReason: `${"r".repeat(499)}Z` });

    await reporter.report(job);

    expect(calls[0]?.[1].reason).toBe(`${"r".repeat(499)}Z`);
  });

  it("reports an empty reason when the job has no failedReason", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({ failedReason: undefined });

    await reporter.report(job);

    expect(calls[0]?.[1].reason).toBe("");
  });

  it("writes the stamp only after emit resolved", async () => {
    const order: string[] = [];
    const gate = deferred();
    const { reporter } = setup(recordingEmit(() => gate.promise, order));
    const { job, stamps } = failedJob({}, { order });

    const reported = reporter.report(job);
    await flush();
    expect(order).toStrictEqual(["emit:start"]);
    expect(stamps).toStrictEqual([]);
    gate.resolve();

    expect(await reported).toBe(true);
    expect(order).toStrictEqual(["emit:start", "emit:end", "stamp"]);
  });

  it("does not stamp and returns false when emit rejects, logging an error", async () => {
    const { reporter, log } = setup(
      recordingEmit(async () => {
        throw new Error("bus down");
      }),
    );
    const { job, stamps } = failedJob();

    const reported = await reporter.report(job);

    expect(reported).toBe(false);
    expect(stamps).toStrictEqual([]);
    expect(errorCount(log)).toBe(1);
  });

  it("reports the job again after a rejected emit", async () => {
    let failing = true;
    const emitter = recordingEmit(async () => {
      if (failing) {
        throw new Error("bus down");
      }
    });
    const { reporter, calls } = setup(emitter);
    const { job, stamps } = failedJob();

    expect(await reporter.report(job)).toBe(false);
    failing = false;
    expect(await reporter.report(job)).toBe(true);

    expect(calls).toHaveLength(2);
    expect(stamps).toHaveLength(1);
  });

  it("never throws when emit throws synchronously", async () => {
    const log = recordingLogger();
    const reporter = createFailedReporter({
      emit: () => {
        throw new Error("sync failure");
      },
      now: () => NOW,
      log,
    });
    const { job, stamps } = failedJob();

    await expect(reporter.report(job)).resolves.toBe(false);
    expect(stamps).toStrictEqual([]);
    expect(errorCount(log)).toBe(1);
  });

  it("returns true and logs an error when the stamp fails", async () => {
    const { reporter, log, calls } = setup();
    const { job } = failedJob({}, { stampError: new Error("redis down") });

    const reported = await reporter.report(job);

    expect(reported).toBe(true);
    expect(calls).toHaveLength(1);
    expect(errorCount(log)).toBe(1);
  });

  it("leaves a job whose stamp failed for the next sweep, which reports it again", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({}, { stampError: new Error("redis down") });
    const { source } = pagedSource([job]);

    expect(await reporter.report(job)).toBe(true);
    expect(await reporter.sweep([source])).toBe(1);

    expect(calls).toHaveLength(2);
  });

  it("emits nothing for a system job", async () => {
    const { reporter, calls } = setup();
    const { job, stamps } = failedJob({
      data: envelope({ organizationId: null, actorUserId: null }),
    });

    expect(await reporter.report(job)).toBe(false);
    expect(calls).toStrictEqual([]);
    expect(stamps).toStrictEqual([]);
  });

  it("emits nothing for a job enqueued by a jobs.failed subscriber", async () => {
    const { reporter, calls } = setup();
    const { job, stamps } = failedJob({
      data: envelope({ cause: "jobs.failed" }),
    });

    expect(await reporter.report(job)).toBe(false);
    expect(calls).toStrictEqual([]);
    expect(stamps).toStrictEqual([]);
  });

  it("emits nothing for a job already stamped", async () => {
    const { reporter, calls } = setup();
    const { job, stamps } = failedJob({
      data: envelope({ failedReportedAt: "2026-11-28T09:00:00.000Z" }),
    });

    expect(await reporter.report(job)).toBe(false);
    expect(calls).toStrictEqual([]);
    expect(stamps).toStrictEqual([]);
  });

  it("emits nothing for a job without an id", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({ id: undefined });

    expect(await reporter.report(job)).toBe(false);
    expect(calls).toStrictEqual([]);
  });

  it("emits nothing and does not throw for data that is not an envelope", async () => {
    const { reporter, calls } = setup();
    const { job, stamps } = failedJob({ data: { organizationId: "org-a" } });

    await expect(reporter.report(job)).resolves.toBe(false);
    expect(calls).toStrictEqual([]);
    expect(stamps).toStrictEqual([]);
  });
});

describe("createFailedReporter: in-flight set", () => {
  it("reports a job once when report is called twice while the first emit is pending", async () => {
    const gate = deferred();
    const { reporter, calls } = setup(recordingEmit(() => gate.promise));
    const { job, stamps } = failedJob();

    const first = reporter.report(job);
    await flush();
    const second = await reporter.report(job);
    gate.resolve();

    expect(second).toBe(false);
    expect(await first).toBe(true);
    expect(calls).toHaveLength(1);
    expect(stamps).toHaveLength(1);
  });

  it("reports a job once when the listener and the sweep race in one process", async () => {
    const gate = deferred();
    const { reporter, calls } = setup(recordingEmit(() => gate.promise));
    const { job } = failedJob({}, { keepsStamp: true });
    const { source } = pagedSource([job]);

    const listener = reporter.report(job);
    await flush();
    const swept = await reporter.sweep([source]);
    gate.resolve();
    await listener;

    expect(swept).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("releases the id when the report finished, so a later report emits again", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob();

    expect(await reporter.report(job)).toBe(true);
    expect(await reporter.report(job)).toBe(true);

    expect(calls).toHaveLength(2);
  });

  it("tracks ids separately: two different jobs in flight are both reported", async () => {
    const gate = deferred();
    const { reporter, calls } = setup(recordingEmit(() => gate.promise));
    const { job: first } = failedJob({ id: "job-1" });
    const { job: second } = failedJob({ id: "job-2" });

    const reports = Promise.all([
      reporter.report(first),
      reporter.report(second),
    ]);
    await flush();
    gate.resolve();

    expect(await reports).toStrictEqual([true, true]);
    expect(calls.map(([, payload]) => payload.jobId)).toStrictEqual([
      "job-1",
      "job-2",
    ]);
  });
});

describe("createFailedReporter: sweep", () => {
  it("reads the failed set in pages of 100 until a short page and reports every job", async () => {
    const jobs = Array.from(
      { length: 230 },
      (_, index) => failedJob({ id: `job-${index}` }).job,
    );
    const { reporter, calls } = setup();
    const { source, calls: pages } = pagedSource(jobs);

    const reported = await reporter.sweep([source]);

    expect(pages).toStrictEqual([
      [0, 99],
      [100, 199],
      [200, 299],
    ]);
    expect(reported).toBe(230);
    expect(calls).toHaveLength(230);
  });

  it("reads one more page after a full last page", async () => {
    const jobs = Array.from(
      { length: 100 },
      (_, index) => failedJob({ id: `job-${index}` }).job,
    );
    const { reporter } = setup();
    const { source, calls: pages } = pagedSource(jobs);

    expect(await reporter.sweep([source])).toBe(100);
    expect(pages).toStrictEqual([
      [0, 99],
      [100, 199],
    ]);
  });

  it("reads an empty source once and reports nothing", async () => {
    const { reporter, calls } = setup();
    const { source, calls: pages } = pagedSource([]);

    expect(await reporter.sweep([source])).toBe(0);
    expect(pages).toStrictEqual([[0, 99]]);
    expect(calls).toStrictEqual([]);
  });

  it("sweeps every source", async () => {
    const { reporter, calls } = setup();
    const first = pagedSource([failedJob({ id: "job-1" }).job]);
    const second = pagedSource([failedJob({ id: "job-2" }).job]);

    expect(await reporter.sweep([first.source, second.source])).toBe(2);
    expect(first.calls).toStrictEqual([[0, 99]]);
    expect(second.calls).toStrictEqual([[0, 99]]);
    expect(calls.map(([, payload]) => payload.jobId)).toStrictEqual([
      "job-1",
      "job-2",
    ]);
  });

  it("reports only unstamped organization jobs and counts them", async () => {
    const { reporter, calls } = setup();
    const { source } = pagedSource([
      failedJob({ id: "job-1" }).job,
      failedJob({
        id: "job-2",
        data: envelope({ failedReportedAt: "2026-11-28T09:00:00.000Z" }),
      }).job,
      failedJob({
        id: "job-3",
        data: envelope({ organizationId: null, actorUserId: null }),
      }).job,
      failedJob({ id: "job-4", data: envelope({ cause: "jobs.failed" }) }).job,
      failedJob({ id: "job-5" }).job,
    ]);

    expect(await reporter.sweep([source])).toBe(2);
    expect(calls.map(([, payload]) => payload.jobId)).toStrictEqual([
      "job-1",
      "job-5",
    ]);
  });

  it("reports a job on the first sweep and not on the next once stamped", async () => {
    const { reporter, calls } = setup();
    const { job } = failedJob({}, { keepsStamp: true });
    const { source } = pagedSource([job]);

    expect(await reporter.sweep([source])).toBe(1);
    expect(await reporter.sweep([source])).toBe(0);
    expect(calls).toHaveLength(1);
  });
});

describe("startFailedSweep", () => {
  it("sweeps once immediately and then every intervalMs until stopped", async () => {
    vi.useFakeTimers();
    const { reporter } = setup();
    const { source, calls: pages } = pagedSource([]);

    const sweep = startFailedSweep(reporter, [source], {
      intervalMs: 1000,
      log: recordingLogger(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(pages).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(pages).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pages).toHaveLength(2);
    sweep.stop();
    await vi.advanceTimersByTimeAsync(5000);

    expect(pages).toHaveLength(2);
  });

  it("sweeps every 5 minutes by default", async () => {
    vi.useFakeTimers();
    const { reporter } = setup();
    const { source, calls: pages } = pagedSource([]);

    const sweep = startFailedSweep(reporter, [source], {
      log: recordingLogger(),
    });
    await vi.advanceTimersByTimeAsync(299_999);
    expect(pages).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pages).toHaveLength(2);
    sweep.stop();
  });

  it("reports an unstamped failed job found by the boot sweep", async () => {
    vi.useFakeTimers();
    const { reporter, calls } = setup();
    const { job } = failedJob({}, { keepsStamp: true });
    const { source } = pagedSource([job]);

    const sweep = startFailedSweep(reporter, [source], {
      intervalMs: 1000,
      log: recordingLogger(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    sweep.stop();

    expect(calls).toHaveLength(1);
  });

  it("logs a sweep that throws and keeps sweeping", async () => {
    vi.useFakeTimers();
    const { reporter } = setup();
    const log = recordingLogger();
    let reads = 0;
    const source: FailedJobSource = {
      getFailed: async () => {
        reads += 1;
        throw new Error("redis down");
      },
    };

    const sweep = startFailedSweep(reporter, [source], {
      intervalMs: 1000,
      log,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(errorCount(log)).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    sweep.stop();

    expect(reads).toBe(2);
    expect(errorCount(log)).toBe(2);
  });
});

describe("createFailedReporter: waitForInFlight", () => {
  it("resolves at once when nothing is in flight", async () => {
    vi.useFakeTimers();
    const { reporter } = setup();
    let done = false;

    void reporter.waitForInFlight(5000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(done).toBe(true);
  });

  it("resolves when the in-flight report finishes before the timeout", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    const { reporter } = setup(recordingEmit(() => gate.promise));
    const { job } = failedJob();
    let done = false;

    const report = reporter.report(job);
    await vi.advanceTimersByTimeAsync(0);
    void reporter.waitForInFlight(5000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    gate.resolve();
    await report;
    await vi.advanceTimersByTimeAsync(0);

    expect(done).toBe(true);
  });

  it("leaves no timer behind when nothing was in flight", async () => {
    vi.useFakeTimers();
    const { reporter } = setup();

    await reporter.waitForInFlight(5000);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timer when the in-flight report finishes early", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    const { reporter } = setup(recordingEmit(() => gate.promise));
    const { job } = failedJob();

    const report = reporter.report(job);
    await vi.advanceTimersByTimeAsync(0);
    const waiting = reporter.waitForInFlight(5000);
    await vi.advanceTimersByTimeAsync(100);
    gate.resolve();
    await report;
    await waiting;

    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after the timeout when a report never finishes", async () => {
    vi.useFakeTimers();
    const { reporter } = setup(
      recordingEmit(() => new Promise(() => undefined)),
    );
    const { job } = failedJob();
    let done = false;

    void reporter.report(job);
    await vi.advanceTimersByTimeAsync(0);
    void reporter.waitForInFlight(5000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(4999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(done).toBe(true);
  });
});

describe("emitJobsFailed through the event bus", () => {
  it("delivers jobs.failed with the job origin while the jobs.failed cause is set", async () => {
    delivery.causes.length = 0;
    delivery.events.length = 0;
    delivery.entries.length = 0;

    await emitJobsFailed(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
      { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" },
    );

    expect(delivery.causes).toStrictEqual(["jobs.failed"]);
    expect(delivery.events).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "jobs.failed",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" },
      },
    ]);
    expect(currentJobCause()).toBeNull();
  });

  it("logs one Event subscriber failed error for the throwing subscriber", async () => {
    await emitJobsFailed(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
      { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" },
    );

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({
        event: "jobs.failed",
        subscriber: "jobs.test-throwing",
      }),
    );
  });

  it("makes an enqueueJob inside a jobs.failed subscriber write cause jobs.failed into the envelope", async () => {
    delivery.entries.length = 0;

    await emitJobsFailed(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
      { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" },
    );

    const entries = delivery.entries as JobOutboxEntry[];
    expect(entries.map((entry) => entry.job)).toStrictEqual([
      "jobs.test-notify",
    ]);
    expect(entries[0]?.envelope.cause).toBe("jobs.failed");
    expect(entries[0]?.envelope.payload).toStrictEqual({ jobId: "job-1" });
  });

  it("is the default emit of createFailedReporter and stamps after a throwing subscriber", async () => {
    delivery.causes.length = 0;
    const reporter = createFailedReporter({
      now: () => NOW,
      log: recordingLogger(),
    });
    const { job, stamps } = failedJob({ id: "job-77" });

    const reported = await reporter.report(job);

    expect(reported).toBe(true);
    expect(delivery.causes).toStrictEqual(["jobs.failed"]);
    expect(stamps).toHaveLength(1);
    expect((stamps[0] as JobEnvelope).failedReportedAt).toBe(
      "2026-11-29T10:00:00.000Z",
    );
  });
});
