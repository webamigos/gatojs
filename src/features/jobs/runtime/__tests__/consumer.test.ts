// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { UnrecoverableError } from "bullmq";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import {
  JobFailure,
  JobPayloadMismatchError,
  JobTimeoutError,
  type EnqueueJob,
  type JobContext,
  type JobDefinition,
  type JobEnvelope,
  type JobRegistry,
  type JobScope,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";
import {
  createJobProcessor,
  toProcessorError,
  type ProcessableJob,
} from "../consumer";

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown> | undefined;
}

type RecordingLogger = Logger & { entries: LogEntry[] };

type Ctx = JobContext<JobScope>;
type Run = (payload: Record<string, unknown>, ctx: Ctx) => unknown;

const TRACEPARENT = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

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

function orgJob(run: Run, extra: Partial<JobDefinition> = {}): RegisteredJob {
  return {
    name: "x.y",
    module: "x",
    definition: {
      scope: "organization",
      payload: z.object({ n: z.number() }),
      run: run as JobDefinition["run"],
      ...extra,
    },
  };
}

function systemJob(run: Run): RegisteredJob {
  return {
    name: "x.sys",
    module: "x",
    definition: {
      scope: "system",
      payload: z.object({ n: z.number() }),
      run: run as JobDefinition["run"],
    },
  };
}

function registryOf(...jobs: RegisteredJob[]): Pick<JobRegistry, "job"> {
  return { job: (name) => jobs.find((job) => job.name === name) };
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

function systemEnvelope(overrides: Partial<JobEnvelope> = {}): JobEnvelope {
  return envelope({ organizationId: null, actorUserId: null, ...overrides });
}

function fakeJob(
  data: unknown,
  overrides: Partial<ProcessableJob> = {},
): { job: ProcessableJob; progress: unknown[] } {
  const progress: unknown[] = [];
  const job: ProcessableJob = {
    id: "job-1",
    name: "x.y",
    data,
    attemptsMade: 0,
    opts: {},
    updateProgress: async (value) => {
      progress.push(value);
    },
    ...overrides,
  };
  return { job, progress };
}

const noEnqueue: EnqueueJob = async () => ({
  outboxId: "outbox-1",
  duplicate: false,
});

function setup(options: {
  jobs: RegisteredJob[];
  organizations?: Readonly<Record<string, string | null>>;
  appTimezone?: string;
  scheduleTimezones?: Readonly<Record<string, string>>;
  lookupError?: Error;
  enqueueJob?: EnqueueJob;
}) {
  const log = recordingLogger();
  const checked: string[] = [];
  const scheduleLookups: string[] = [];
  const processor = createJobProcessor({
    registry: registryOf(...options.jobs),
    findOrganization: async (organizationId) => {
      checked.push(organizationId);
      if (options.lookupError !== undefined) {
        throw options.lookupError;
      }
      const timezone = (options.organizations ?? { "org-a": "Europe/Warsaw" })[
        organizationId
      ];
      return timezone === undefined ? null : { timezone };
    },
    enqueueJob: options.enqueueJob ?? noEnqueue,
    appTimezone: options.appTimezone,
    scheduleTimezone: (scheduleId) => {
      scheduleLookups.push(scheduleId);
      return options.scheduleTimezones?.[scheduleId];
    },
    log,
  });
  return { processor, log, checked, scheduleLookups };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  const outcome = await promise.then(
    () => ({ resolved: true }),
    (error: unknown) => ({ resolved: false, error }),
  );
  expect(outcome.resolved).toBe(false);
  return (outcome as { error: unknown }).error;
}

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function serialized(entries: readonly LogEntry[]): string {
  return JSON.stringify(entries, (_key, value: unknown) =>
    value instanceof Error
      ? { ...value, name: value.name, message: value.message }
      : value,
  );
}

describe("toProcessorError", () => {
  it("turns a non-retryable JobFailure into an UnrecoverableError with its message", () => {
    const mapped = toProcessorError(new JobFailure("x", { retryable: false }));

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe("x");
  });

  it("returns a retryable JobFailure unchanged", () => {
    const failure = new JobFailure("x", { retryable: true });

    const mapped = toProcessorError(failure);

    expect(mapped).toBe(failure);
    expect(mapped).not.toBeInstanceOf(UnrecoverableError);
  });

  it("returns a plain Error unchanged so BullMQ retries it", () => {
    const error = new Error("boom");

    expect(toProcessorError(error)).toBe(error);
  });

  it("turns a DomainError into an UnrecoverableError with its message", () => {
    const mapped = toProcessorError(new DomainError("invoice already sent"));

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe("invoice already sent");
  });

  it("turns a JobPayloadMismatchError into an UnrecoverableError with its message", () => {
    const mapped = toProcessorError(new JobPayloadMismatchError("x.y"));

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe("payload does not match x.y v1");
  });

  it("returns a JobTimeoutError unchanged so BullMQ retries it", () => {
    const error = new JobTimeoutError("x.y timed out after 1000 ms");

    expect(toProcessorError(error)).toBe(error);
  });

  it("returns a thrown non-Error value unchanged", () => {
    expect(toProcessorError("plain string")).toBe("plain string");
  });
});

describe("createJobProcessor: job lookup and envelope", () => {
  it("rejects a job name with no handler with UnrecoverableError and logs it at error", async () => {
    const { processor, log } = setup({ jobs: [] });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("no handler for x.y");
    expect(log.entries).toContainEqual({
      level: "error",
      message: "no handler for job",
      attributes: expect.objectContaining({ job: "x.y" }),
    });
  });

  it("rejects a payload that does not match the job schema with UnrecoverableError and never runs the handler", async () => {
    const run = vi.fn();
    const { processor } = setup({ jobs: [orgJob(run)] });

    const error = await rejection(
      processor(fakeJob(envelope({ payload: { n: "4111-secret" } })).job),
    );

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("payload does not match x.y v1");
    expect(run).not.toHaveBeenCalled();
  });

  it("never writes the mismatching payload into the log", async () => {
    const { processor, log } = setup({ jobs: [orgJob(() => undefined)] });

    await rejection(
      processor(fakeJob(envelope({ payload: { n: "4111-secret" } })).job),
    );

    expect(serialized(log.entries)).not.toContain("4111-secret");
  });

  it("rejects data that is not a v1 envelope with UnrecoverableError", async () => {
    const run = vi.fn();
    const { processor } = setup({ jobs: [orgJob(run)] });

    const error = await rejection(processor(fakeJob({ n: 1 }).job));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("payload does not match x.y v1");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects a system envelope for an organization job with UnrecoverableError", async () => {
    const run = vi.fn();
    const { processor } = setup({ jobs: [orgJob(run)] });

    const error = await rejection(processor(fakeJob(systemEnvelope()).job));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("payload does not match x.y v1");
    expect(run).not.toHaveBeenCalled();
  });

  it("passes the payload parsed by the job schema, without unknown keys", async () => {
    const payloads: unknown[] = [];
    const { processor } = setup({
      jobs: [orgJob((payload) => void payloads.push(payload))],
    });

    const outcome = await processor(
      fakeJob(envelope({ payload: { n: 7, extra: "dropped" } })).job,
    );

    expect(outcome).toBe("completed");
    expect(payloads).toStrictEqual([{ n: 7 }]);
  });
});

describe("createJobProcessor: organization gone", () => {
  it("skips an organization job whose organization is gone, without running the handler and without throwing", async () => {
    const run = vi.fn();
    const { processor, checked } = setup({
      jobs: [orgJob(run)],
      organizations: {},
    });

    const outcome = await processor(fakeJob(envelope()).job);

    expect(outcome).toBe("skipped");
    expect(run).not.toHaveBeenCalled();
    expect(checked).toStrictEqual(["org-a"]);
  });

  it("logs exactly one info entry 'organization gone, job skipped' with job, jobId and organizationId", async () => {
    const { processor, log } = setup({
      jobs: [orgJob(() => undefined)],
      organizations: {},
    });

    await processor(fakeJob(envelope()).job);

    const skips = log.entries.filter(
      (entry) => entry.message === "organization gone, job skipped",
    );
    expect(skips).toHaveLength(1);
    expect(skips[0]?.level).toBe("info");
    expect(skips[0]?.attributes).toEqual(
      expect.objectContaining({
        job: "x.y",
        jobId: "job-1",
        organizationId: "org-a",
      }),
    );
  });

  it("checks the organization of the envelope, not another one", async () => {
    const run = vi.fn();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: { "org-b": null },
    });

    const outcome = await processor(fakeJob(envelope()).job);

    expect(outcome).toBe("skipped");
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the handler and completes when the organization exists", async () => {
    const run = vi.fn();
    const { processor } = setup({ jobs: [orgJob(run)] });

    const outcome = await processor(fakeJob(envelope()).job);

    expect(outcome).toBe("completed");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs a system job without looking up an organization", async () => {
    const run = vi.fn();
    const { processor, checked } = setup({
      jobs: [systemJob(run)],
      organizations: {},
    });

    const outcome = await processor(
      fakeJob(systemEnvelope(), { name: "x.sys" }).job,
    );

    expect(outcome).toBe("completed");
    expect(run).toHaveBeenCalledTimes(1);
    expect(checked).toStrictEqual([]);
  });

  it("rejects with the lookup error, retryable, when findOrganization fails", async () => {
    const run = vi.fn();
    const failure = new Error("database unavailable");
    const { processor } = setup({ jobs: [orgJob(run)], lookupError: failure });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBe(failure);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("createJobProcessor: ctx.timezone", () => {
  function timezoneRecorder() {
    const timezones: string[] = [];
    const run: Run = (_payload, ctx) => void timezones.push(ctx.timezone);
    return { timezones, run };
  }

  it("is the organization's timezone, not the app default", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: { "org-a": "America/New_York" },
      appTimezone: "Europe/Warsaw",
    });

    await processor(fakeJob(envelope()).job);

    expect(timezones).toStrictEqual(["America/New_York"]);
  });

  it("is the app default when the organization never chose a timezone", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: { "org-a": null },
      appTimezone: "Europe/Warsaw",
    });

    const outcome = await processor(fakeJob(envelope()).job);

    expect(outcome).toBe("completed");
    expect(timezones).toStrictEqual(["Europe/Warsaw"]);
  });

  it("is UTC when neither the organization nor the app has a timezone", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: { "org-a": null },
    });

    await processor(fakeJob(envelope()).job);

    expect(timezones).toStrictEqual(["UTC"]);
  });

  it("is the app default for a system job without a schedule, with no organization or schedule lookup", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor, checked, scheduleLookups } = setup({
      jobs: [systemJob(run)],
      organizations: { "org-a": "Asia/Tokyo" },
      appTimezone: "Europe/Warsaw",
      scheduleTimezones: { "reports.daily": "Asia/Tokyo" },
    });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(timezones).toStrictEqual(["Europe/Warsaw"]);
    expect(checked).toStrictEqual([]);
    expect(scheduleLookups).toStrictEqual([]);
  });

  it("is the zone of the schedule that started a system job, not the app default", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor, checked, scheduleLookups } = setup({
      jobs: [systemJob(run)],
      appTimezone: "Europe/Warsaw",
      scheduleTimezones: {
        "reports.daily": "Asia/Tokyo",
        "reports.weekly": "America/New_York",
      },
    });

    await processor(
      fakeJob(systemEnvelope(), {
        name: "x.sys",
        repeatJobKey: "reports.daily",
      }).job,
    );

    expect(timezones).toStrictEqual(["Asia/Tokyo"]);
    expect(scheduleLookups).toStrictEqual(["reports.daily"]);
    expect(checked).toStrictEqual([]);
  });

  it.each([
    ["the app default", "Europe/Warsaw", "Europe/Warsaw"],
    ["UTC without an app timezone", undefined, "UTC"],
  ])(
    "is %s for a system job whose schedule is gone",
    async (_zone, appTimezone, expected) => {
      const { timezones, run } = timezoneRecorder();
      const { processor } = setup({
        jobs: [systemJob(run)],
        appTimezone,
        scheduleTimezones: { "reports.weekly": "America/New_York" },
      });

      const outcome = await processor(
        fakeJob(systemEnvelope(), {
          name: "x.sys",
          repeatJobKey: "reports.daily",
        }).job,
      );

      expect(outcome).toBe("completed");
      expect(timezones).toStrictEqual([expected]);
    },
  );

  it.each([
    ["the organization's timezone", "America/New_York", "America/New_York"],
    [
      "the app default when the organization never chose one",
      null,
      "Europe/Warsaw",
    ],
  ])(
    "is %s for an organization job, never the zone of its schedule",
    async (_zone, organizationTimezone, expected) => {
      const { timezones, run } = timezoneRecorder();
      const { processor } = setup({
        jobs: [orgJob(run)],
        organizations: { "org-a": organizationTimezone },
        appTimezone: "Europe/Warsaw",
        scheduleTimezones: { "reports.daily": "Asia/Tokyo" },
      });

      await processor(
        fakeJob(envelope(), { repeatJobKey: "reports.daily" }).job,
      );

      expect(timezones).toStrictEqual([expected]);
    },
  );

  it("is the app default for a scheduled system job when the processor knows no schedule zones", async () => {
    const { timezones, run } = timezoneRecorder();
    const processor = createJobProcessor({
      registry: registryOf(systemJob(run)),
      findOrganization: async () => null,
      enqueueJob: noEnqueue,
      appTimezone: "Europe/Warsaw",
      log: recordingLogger(),
    });

    const outcome = await processor(
      fakeJob(systemEnvelope(), {
        name: "x.sys",
        repeatJobKey: "reports.daily",
      }).job,
    );

    expect(outcome).toBe("completed");
    expect(timezones).toStrictEqual(["Europe/Warsaw"]);
  });

  it("is UTC for a system job without an app timezone", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({ jobs: [systemJob(run)] });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(timezones).toStrictEqual(["UTC"]);
  });

  it("skips the job of a gone organization even when the app has a timezone", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: {},
      appTimezone: "Europe/Warsaw",
    });

    const outcome = await processor(fakeJob(envelope()).job);

    expect(outcome).toBe("skipped");
    expect(timezones).toStrictEqual([]);
  });

  it("follows a timezone changed between two attempts, with one lookup per attempt", async () => {
    const { timezones, run } = timezoneRecorder();
    const organizations: Record<string, string | null> = {
      "org-a": "Europe/Warsaw",
    };
    const { processor, checked } = setup({
      jobs: [orgJob(run)],
      organizations,
    });

    await processor(fakeJob(envelope()).job);
    organizations["org-a"] = "Asia/Tokyo";
    await processor(fakeJob(envelope(), { attemptsMade: 1 }).job);

    expect(timezones).toStrictEqual(["Europe/Warsaw", "Asia/Tokyo"]);
    expect(checked).toStrictEqual(["org-a", "org-a"]);
  });

  it("gives jobs of two organizations their own timezones", async () => {
    const { timezones, run } = timezoneRecorder();
    const { processor } = setup({
      jobs: [orgJob(run)],
      organizations: { "org-a": "America/New_York", "org-b": "Asia/Tokyo" },
    });

    await processor(fakeJob(envelope()).job);
    await processor(fakeJob(envelope({ organizationId: "org-b" })).job);

    expect(timezones).toStrictEqual(["America/New_York", "Asia/Tokyo"]);
  });
});

describe("createJobProcessor: organization scope", () => {
  it("runs an organization job inside the scope of its organization", async () => {
    const scopes: Array<string | undefined> = [];
    const { processor } = setup({
      jobs: [orgJob(() => void scopes.push(currentOrganizationScope()))],
    });

    await processor(fakeJob(envelope()).job);

    expect(scopes).toStrictEqual(["org-a"]);
    expect(currentOrganizationScope()).toBeUndefined();
  });

  it("runs a system job with no organization scope", async () => {
    const scopes: Array<string | undefined> = [];
    const { processor } = setup({
      jobs: [systemJob(() => void scopes.push(currentOrganizationScope()))],
    });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(scopes).toStrictEqual([undefined]);
  });

  it("keeps the scopes of two concurrent jobs of different organizations apart", async () => {
    const gate = deferred();
    const scopes: Array<[number, string | undefined]> = [];
    const { processor } = setup({
      jobs: [
        orgJob(async (payload) => {
          await gate.promise;
          scopes.push([payload.n as number, currentOrganizationScope()]);
        }),
      ],
      organizations: { "org-a": null, "org-b": null },
    });

    const first = processor(fakeJob(envelope({ payload: { n: 1 } })).job);
    const second = processor(
      fakeJob(envelope({ organizationId: "org-b", payload: { n: 2 } }), {
        id: "job-2",
      }).job,
    );
    gate.resolve();
    await Promise.all([first, second]);

    expect(scopes.sort(([left], [right]) => left - right)).toStrictEqual([
      [1, "org-a"],
      [2, "org-b"],
    ]);
  });
});

describe("createJobProcessor: handler context", () => {
  it("gives an organization job a frozen ctx built from the envelope, the job and the options", async () => {
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob((_payload, ctx) => {
          captured = ctx;
        }),
      ],
    });

    await processor(
      fakeJob(envelope({ actorUserId: "u7", serviceMode: true }), {
        id: "job-42",
        attemptsMade: 2,
        opts: { attempts: 5 },
      }).job,
    );

    expect(Object.isFrozen(captured)).toBe(true);
    expect(captured?.organizationId).toBe("org-a");
    expect(captured?.actorUserId).toBe("u7");
    expect(captured?.serviceMode).toBe(true);
    expect(captured?.timezone).toBe("Europe/Warsaw");
    expect(captured?.jobId).toBe("job-42");
    expect(captured?.attempt).toBe(3);
    expect(captured?.maxAttempts).toBe(5);
    expect(captured?.signal.aborted).toBe(false);
  });

  it("defaults maxAttempts to 3 when the job has no attempts option", async () => {
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob((_payload, ctx) => {
          captured = ctx;
        }),
      ],
    });

    await processor(fakeJob(envelope()).job);

    expect(captured?.attempt).toBe(1);
    expect(captured?.maxAttempts).toBe(3);
  });

  it("gives a system job a ctx without the organizationId key", async () => {
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        systemJob((_payload, ctx) => {
          captured = ctx;
        }),
      ],
    });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(captured).toBeDefined();
    expect(Object.isFrozen(captured)).toBe(true);
    expect(Object.hasOwn(captured as object, "organizationId")).toBe(false);
    expect(captured?.actorUserId).toBeNull();
  });

  it("binds ctx.log to job, jobId, organizationId and attempt", async () => {
    const { processor, log } = setup({
      jobs: [orgJob((_payload, ctx) => ctx.log.warn("halfway", { step: 2 }))],
    });

    await processor(fakeJob(envelope(), { attemptsMade: 1 }).job);

    expect(log.entries).toContainEqual({
      level: "warn",
      message: "halfway",
      attributes: {
        step: 2,
        job: "x.y",
        jobId: "job-1",
        organizationId: "org-a",
        attempt: 2,
      },
    });
  });

  it("binds ctx.log of a system job without organizationId", async () => {
    const { processor, log } = setup({
      jobs: [systemJob((_payload, ctx) => ctx.log.info("pruned"))],
    });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(log.entries).toContainEqual({
      level: "info",
      message: "pruned",
      attributes: { job: "x.sys", jobId: "job-1", attempt: 1 },
    });
  });

  it("reports ctx.progress(stage) as job progress { stage }", async () => {
    const { processor } = setup({
      jobs: [orgJob(async (_payload, ctx) => ctx.progress("download"))],
    });
    const { job, progress } = fakeJob(envelope());

    await processor(job);

    expect(progress).toStrictEqual([{ stage: "download" }]);
  });

  it("logs a failing progress update at warn and still completes the job", async () => {
    let progressOutcome: string | undefined;
    const { processor, log } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          progressOutcome = await ctx.progress("upload").then(
            () => "resolved",
            () => "rejected",
          );
        }),
      ],
    });
    const { job } = fakeJob(envelope(), {
      updateProgress: async () => {
        throw new Error("redis down");
      },
    });

    const outcome = await processor(job);

    expect(outcome).toBe("completed");
    expect(progressOutcome).toBe("resolved");
    expect(log.entries.some((entry) => entry.level === "warn")).toBe(true);
  });

  it("enqueues through ctx.enqueue with the envelope's origin and returns the enqueue result", async () => {
    const calls: Parameters<EnqueueJob>[] = [];
    const enqueueJob: EnqueueJob = async (...args) => {
      calls.push(args);
      return { outboxId: "outbox-9", duplicate: true };
    };
    const results: unknown[] = [];
    const { processor } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          results.push(
            await ctx.enqueue("x.next", { n: 2 }, { jobKey: "k-1" }),
          );
        }),
      ],
      enqueueJob,
    });

    await processor(
      fakeJob(envelope({ actorUserId: "u7", serviceMode: true })).job,
    );

    expect(calls).toStrictEqual([
      [
        { organizationId: "org-a", actorUserId: "u7", serviceMode: true },
        "x.next",
        { n: 2 },
        { jobKey: "k-1" },
      ],
    ]);
    expect(results).toStrictEqual([{ outboxId: "outbox-9", duplicate: true }]);
  });

  it("enqueues from a system job with a system origin", async () => {
    const calls: Parameters<EnqueueJob>[] = [];
    const enqueueJob: EnqueueJob = async (...args) => {
      calls.push(args);
      return { outboxId: "outbox-3", duplicate: false };
    };
    const { processor } = setup({
      jobs: [
        systemJob(async (_payload, ctx) => {
          await ctx.enqueue("x.sys", { n: 3 }, {});
        }),
      ],
      enqueueJob,
    });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    expect(calls).toStrictEqual([
      [
        { organizationId: null, actorUserId: null, serviceMode: false },
        "x.sys",
        { n: 3 },
        {},
      ],
    ]);
  });
});

describe("createJobProcessor: abort signal", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function waitForAbort(ctx: Ctx): Promise<never> {
    return new Promise((_resolve, reject) => {
      ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), {
        once: true,
      });
    });
  }

  it("aborts ctx.signal with a JobTimeoutError when timeoutMs elapses, and the error stays retryable", async () => {
    vi.useFakeTimers();
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob(
          async (_payload, ctx) => {
            captured = ctx;
            await waitForAbort(ctx);
          },
          { timeoutMs: 1000 },
        ),
      ],
    });

    const outcome = processor(fakeJob(envelope()).job).then(
      () => "resolved",
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(999);
    expect(captured?.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(captured?.signal.aborted).toBe(true);
    const reason: unknown = captured?.signal.reason;
    expect(reason).toBeInstanceOf(JobTimeoutError);
    expect((reason as Error).message).toBe("x.y timed out after 1000 ms");
    expect(await outcome).toBe(reason);
  });

  it("clears the timeout once the handler settled", async () => {
    vi.useFakeTimers();
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob(
          (_payload, ctx) => {
            captured = ctx;
          },
          { timeoutMs: 1000 },
        ),
      ],
    });

    await processor(fakeJob(envelope()).job);
    await vi.advanceTimersByTimeAsync(5000);

    expect(captured?.signal.aborted).toBe(false);
  });

  it("aborts ctx.signal when the BullMQ signal aborts", async () => {
    const started = deferred();
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          captured = ctx;
          started.resolve();
          await waitForAbort(ctx);
        }),
      ],
    });
    const controller = new AbortController();

    const outcome = processor(
      fakeJob(envelope()).job,
      "token-1",
      controller.signal,
    ).then(
      () => "resolved",
      () => "rejected",
    );
    await started.promise;
    expect(captured?.signal.aborted).toBe(false);
    controller.abort(new Error("worker shutdown timeout"));

    expect(captured?.signal.aborted).toBe(true);
    expect(await outcome).toBe("rejected");
  });

  it("times out a handler that ignores ctx.signal", async () => {
    vi.useFakeTimers();
    const { processor } = setup({
      jobs: [orgJob(() => new Promise(() => undefined), { timeoutMs: 1000 })],
    });

    const outcome = processor(fakeJob(envelope()).job).then(
      () => "resolved",
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(999);
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const error = await outcome;
    expect(error).toBeInstanceOf(JobTimeoutError);
    expect((error as Error).message).toBe("x.y timed out after 1000 ms");
  });

  it("never aborts a job without timeoutMs, however long it runs", async () => {
    vi.useFakeTimers();
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          captured = ctx;
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }),
      ],
    });

    const outcome = processor(fakeJob(envelope()).job);
    await vi.advanceTimersByTimeAsync(5000);

    expect(await outcome).toBe("completed");
    expect(captured?.signal.aborted).toBe(false);
  });

  it("hands the handler an aborted ctx.signal when the BullMQ signal is already aborted", async () => {
    const seen: boolean[] = [];
    const { processor } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          seen.push(ctx.signal.aborted);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }),
      ],
    });
    const controller = new AbortController();
    controller.abort(new Error("worker shutdown timeout"));

    await rejection(
      processor(fakeJob(envelope()).job, "token-1", controller.signal),
    );

    expect(seen).toStrictEqual([true]);
  });

  it("rejects a quick handler when the BullMQ signal is already aborted before the call", async () => {
    const seen: boolean[] = [];
    const { processor } = setup({
      jobs: [
        orgJob(async (_payload, ctx) => {
          seen.push(ctx.signal.aborted);
        }),
      ],
    });
    const controller = new AbortController();
    controller.abort(new Error("worker shutdown timeout"));

    await rejection(
      processor(fakeJob(envelope()).job, "token-1", controller.signal),
    );

    expect(seen.every((aborted) => aborted)).toBe(true);
  });

  it("leaves a finished job's ctx.signal alone when the BullMQ signal aborts later", async () => {
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob((_payload, ctx) => {
          captured = ctx;
        }),
      ],
    });
    const controller = new AbortController();

    expect(
      await processor(fakeJob(envelope()).job, "token-1", controller.signal),
    ).toBe("completed");
    controller.abort(new Error("worker shutdown timeout"));

    expect(captured?.signal.aborted).toBe(false);
  });
});

describe("createJobProcessor: failure mapping", () => {
  it("rejects with UnrecoverableError when the handler throws a non-retryable JobFailure", async () => {
    const { processor } = setup({
      jobs: [
        orgJob(() => {
          throw new JobFailure("x", { retryable: false });
        }),
      ],
    });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("x");
  });

  it("rejects with the same error when the handler throws a plain Error", async () => {
    const boom = new Error("boom");
    const { processor } = setup({
      jobs: [
        orgJob(async () => {
          throw boom;
        }),
      ],
    });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBe(boom);
  });

  it("rejects with the same error when the handler throws a retryable JobFailure", async () => {
    const failure = new JobFailure("try later", { retryable: true });
    const { processor } = setup({
      jobs: [
        orgJob(() => {
          throw failure;
        }),
      ],
    });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBe(failure);
  });

  it("rejects with UnrecoverableError when the handler throws a DomainError", async () => {
    const { processor } = setup({
      jobs: [
        orgJob(() => {
          throw new DomainError("invoice already sent");
        }),
      ],
    });

    const error = await rejection(processor(fakeJob(envelope()).job));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe("invoice already sent");
  });
});

describe("createJobProcessor: consumer span", () => {
  const exporter = new InMemorySpanExporter();
  let provider: BasicTracerProvider;

  beforeAll(() => {
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable(),
    );
    provider = new BasicTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(exporter)],
    });
    trace.setGlobalTracerProvider(provider);
  });

  beforeEach(() => {
    exporter.reset();
  });

  afterAll(async () => {
    trace.disable();
    context.disable();
    await provider.shutdown();
  });

  function jobSpans(name = "job x.y"): ReadableSpan[] {
    return exporter.getFinishedSpans().filter((span) => span.name === name);
  }

  it("runs the handler in a consumer span 'job x.y' whose parent is the envelope traceparent", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });

    await processor(
      fakeJob(
        envelope({ trace: { traceparent: TRACEPARENT, tracestate: "a=1" } }),
      ).job,
    );

    const spans = jobSpans();
    expect(spans).toHaveLength(1);
    const [span] = spans;
    expect(span?.kind).toBe(SpanKind.CONSUMER);
    expect(span?.spanContext().traceId).toBe(
      "0af7651916cd43dd8448eb211c80319c",
    );
    expect(span?.parentSpanContext?.traceId).toBe(
      "0af7651916cd43dd8448eb211c80319c",
    );
    expect(span?.parentSpanContext?.spanId).toBe("b7ad6b7169203331");
    expect(span?.parentSpanContext?.isRemote).toBe(true);
    expect(span?.spanContext().traceState?.get("a")).toBe("1");
  });

  it("makes the job span the active span inside the handler", async () => {
    const active: Array<string | undefined> = [];
    const { processor } = setup({
      jobs: [
        orgJob(
          () => void active.push(trace.getActiveSpan()?.spanContext().spanId),
        ),
      ],
    });

    await processor(
      fakeJob(envelope({ trace: { traceparent: TRACEPARENT } })).job,
    );

    expect(active).toStrictEqual([jobSpans()[0]?.spanContext().spanId]);
    expect(active[0]).toBeDefined();
  });

  it("sets job name, id, attempt and organization id attributes and nothing else", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });

    await processor(
      fakeJob(envelope({ payload: { n: 4242 } }), {
        id: "job-7",
        attemptsMade: 1,
      }).job,
    );

    const [span] = jobSpans();
    expect(span?.attributes).toStrictEqual({
      "gatojs.job.name": "x.y",
      "gatojs.job.id": "job-7",
      "gatojs.job.attempt": 2,
      "gatojs.organization.id": "org-a",
    });
    expect(JSON.stringify(span?.attributes)).not.toContain("4242");
  });

  it("omits the organization id attribute for a system job", async () => {
    const { processor } = setup({ jobs: [systemJob(() => undefined)] });

    await processor(fakeJob(systemEnvelope(), { name: "x.sys" }).job);

    const [span] = jobSpans("job x.sys");
    expect(span?.attributes).toStrictEqual({
      "gatojs.job.name": "x.sys",
      "gatojs.job.id": "job-1",
      "gatojs.job.attempt": 1,
    });
  });

  it("starts a root span without a carrier even when an ambient span is active", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });
    const tracer = trace.getTracer("consumer-test");

    const ambientTraceId = await tracer.startActiveSpan(
      "ambient",
      async (ambient) => {
        await processor(fakeJob(envelope()).job);
        ambient.end();
        return ambient.spanContext().traceId;
      },
    );

    const [span] = jobSpans();
    expect(span).toBeDefined();
    expect(span?.parentSpanContext).toBeUndefined();
    expect(span?.spanContext().traceId).not.toBe(ambientTraceId);
  });

  it("starts a root span when the envelope traceparent is invalid", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });
    const tracer = trace.getTracer("consumer-test");

    const ambientTraceId = await tracer.startActiveSpan(
      "ambient",
      async (ambient) => {
        await processor(
          fakeJob(envelope({ trace: { traceparent: "00-not-a-trace-01" } }))
            .job,
        );
        ambient.end();
        return ambient.spanContext().traceId;
      },
    );

    const [span] = jobSpans();
    expect(span).toBeDefined();
    expect(span?.parentSpanContext).toBeUndefined();
    expect(span?.spanContext().traceId).not.toBe(ambientTraceId);
    expect(span?.spanContext().traceId).not.toBe(
      "0af7651916cd43dd8448eb211c80319c",
    );
  });

  it("marks the span as an error and ends it when the handler throws", async () => {
    const { processor } = setup({
      jobs: [
        orgJob(() => {
          throw new Error("boom");
        }),
      ],
    });

    await rejection(processor(fakeJob(envelope()).job));

    const spans = jobSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.status.code).toBe(SpanStatusCode.ERROR);
  });

  it("does not mark a successful job span as an error", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });

    await processor(fakeJob(envelope()).job);

    const spans = jobSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.status.code).not.toBe(SpanStatusCode.ERROR);
  });

  it.each([
    ["a prefix", `x${TRACEPARENT}`],
    ["a suffix", `${TRACEPARENT}-extra`],
  ])(
    "starts a root span when the traceparent has %s",
    async (_label, traceparent) => {
      const { processor } = setup({ jobs: [orgJob(() => undefined)] });

      await processor(fakeJob(envelope({ trace: { traceparent } })).job);

      const [span] = jobSpans();
      expect(span).toBeDefined();
      expect(span?.parentSpanContext).toBeUndefined();
      expect(span?.spanContext().traceId).not.toBe(
        "0af7651916cd43dd8448eb211c80319c",
      );
    },
  );

  it("uses an empty job id in ctx and in the span for a job without an id", async () => {
    let captured: Ctx | undefined;
    const { processor } = setup({
      jobs: [
        orgJob((_payload, ctx) => {
          captured = ctx;
        }),
      ],
    });

    await processor(fakeJob(envelope(), { id: undefined }).job);

    expect(captured?.jobId).toBe("");
    expect(jobSpans()[0]?.attributes["gatojs.job.id"]).toBe("");
  });

  it("records spans under the gatojs-jobs tracer by default", async () => {
    const { processor } = setup({ jobs: [orgJob(() => undefined)] });

    await processor(fakeJob(envelope()).job);

    expect(jobSpans()[0]?.instrumentationScope.name).toBe("gatojs-jobs");
  });
});
