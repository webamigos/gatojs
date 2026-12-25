import { randomUUID } from "node:crypto";
import type { Logger } from "@gatojs/observability";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import type { EventOrigin } from "@/shared/lib/events";
import {
  JobFailure,
  type EnqueueJob,
  type JobDefinition,
  type JobEnvelope,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { consumerConnection } from "../connection";
import {
  createJobProcessor,
  createJobWorkers,
  findOrganization,
  type JobWorker,
} from "../consumer";
import {
  createFailedReporter,
  startFailedSweep,
  type EmitJobsFailed,
  type JobsFailedPayload,
} from "../failed-report";
import { queueNameFor } from "../queue-names";
import { redisClientListFilter } from "@/test/integration/redis-url";
import { testId } from "@/test/ids";

const OK = "jobs-test.ok";
const FLAKY = "jobs-test.flaky";
const FATAL = "jobs-test.fatal";
const HANG = "jobs-test.hang";
const CANCEL = "jobs-test.cancel";
const LIMITED = "jobs-test.limited";

const WAIT = { timeout: 10_000, interval: 50 };
const LONG_WAIT = { timeout: 15_000, interval: 50 };

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown> | undefined;
}

function recordingLogger(): Logger & { entries: LogEntry[] } {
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

const handled = {
  ok: [] as Array<{ payload: unknown; organizationId: unknown }>,
  hangRuns: 0,
  cancelSignals: [] as AbortSignal[],
};

type Run = (
  payload: Record<string, unknown>,
  ctx: { organizationId?: string; signal: AbortSignal },
) => unknown;

function definition(run: Run) {
  return {
    scope: "organization",
    payload: z.object({ n: z.number() }),
    run: run as JobDefinition["run"],
  } satisfies JobDefinition;
}

const okJob: RegisteredJob = {
  name: OK,
  module: "jobs-test",
  definition: definition((payload, ctx) => {
    handled.ok.push({ payload, organizationId: ctx.organizationId });
  }),
};

const flakyJob: RegisteredJob = {
  name: FLAKY,
  module: "jobs-test",
  definition: definition(() => {
    throw new Error("boom");
  }),
};

const fatalJob: RegisteredJob = {
  name: FATAL,
  module: "jobs-test",
  definition: definition(() => {
    throw new JobFailure("not retryable", { retryable: false });
  }),
};

const hangJob: RegisteredJob = {
  name: HANG,
  module: "jobs-test",
  definition: definition(() => {
    handled.hangRuns += 1;
    return new Promise(() => undefined);
  }),
};

const cancelJob: RegisteredJob = {
  name: CANCEL,
  module: "jobs-test",
  definition: definition(
    (_payload, ctx) =>
      new Promise((_resolve, reject) => {
        handled.cancelSignals.push(ctx.signal);
        ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), {
          once: true,
        });
      }),
  ),
};

const limitedJob: RegisteredJob = {
  name: LIMITED,
  module: "jobs-test",
  definition: { ...definition(() => undefined), globalConcurrency: 2 },
};

const ALL_JOBS = [okJob, flakyJob, fatalJob, hangJob, cancelJob, limitedJob];

function storedEnvelope(
  organizationId: string,
  payload: Record<string, unknown>,
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: testId("user-1"),
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload,
  };
}

let orgA: { id: string };

beforeEach(async () => {
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("findOrganization on a real database", () => {
  it("gives only the timezone of the asked organization", async () => {
    const tokyo = await createOrganization({
      name: "Org Tokyo",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [],
    });
    await prisma.organization.update({
      where: { id: tokyo.id },
      data: { timezone: "Asia/Tokyo" },
    });

    expect(await findOrganization(tokyo.id)).toStrictEqual({
      timezone: "Asia/Tokyo",
    });
  });

  it("gives a null timezone for an organization that never chose one", async () => {
    expect(await findOrganization(orgA.id)).toStrictEqual({ timezone: null });
  });

  it("is null for an id no organization has", async () => {
    expect(await findOrganization(randomUUID())).toBeNull();
  });

  it("is null for a deleted organization", async () => {
    const gone = await createOrganization({
      name: "Org Gone",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [],
    });
    await prisma.organization.delete({ where: { id: gone.id } });

    expect(await findOrganization(gone.id)).toBeNull();
  });
});

const redisUrl = process.env.INTEGRATION_REDIS_URL;

describe.skipIf(!redisUrl)("job workers on real Redis", () => {
  let prefix: string;
  let producer: Redis;
  let queues: Map<string, Queue>;
  let workers: JobWorker[];
  let emitted: Array<[EventOrigin, JobsFailedPayload]>;
  let emit: EmitJobsFailed;
  let log: ReturnType<typeof recordingLogger>;

  const noEnqueue: EnqueueJob = async () => ({
    outboxId: testId("outbox-1"),
    duplicate: false,
  });

  function queue(name: string): Queue {
    const existing = queues.get(name);
    if (existing !== undefined) {
      return existing;
    }
    const created = new Queue(queueNameFor(name), {
      connection: producer,
      prefix,
    });
    queues.set(name, created);
    return created;
  }

  async function startWorkers(
    jobs: readonly RegisteredJob[],
    options: {
      reporter?: ReturnType<typeof createFailedReporter>;
      lockDurationMs?: number;
      stalledIntervalMs?: number;
      autorun?: boolean;
    } = {},
  ): Promise<JobWorker[]> {
    const { autorun = true, ...workerOptions } = options;
    const processor = createJobProcessor({
      registry: { job: (name) => ALL_JOBS.find((job) => job.name === name) },
      findOrganization,
      enqueueJob: noEnqueue,
      log,
    });
    const started = await createJobWorkers({
      jobs,
      processor,
      connection: consumerConnection({
        REDIS_URL: redisUrl ?? "",
        REDIS_PASSWORD: undefined,
      }),
      prefix,
      concurrency: {},
      ...workerOptions,
    });
    workers.push(...started);
    if (autorun) {
      for (const worker of started) {
        worker.run();
      }
    }
    return started;
  }

  async function connectedClients(): Promise<number> {
    const list = (await producer.client("LIST")) as string;
    return list
      .split("\n")
      .filter((line) => line.includes(redisClientListFilter(redisUrl ?? "")))
      .length;
  }

  async function stateOf(name: string, jobId: string): Promise<string> {
    const job = await queue(name).getJob(jobId);
    return job === undefined ? "missing" : await job.getState();
  }

  beforeEach(() => {
    prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    producer = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queues = new Map();
    workers = [];
    emitted = [];
    log = recordingLogger();
    emit = async (origin, payload) => {
      emitted.push([origin, payload]);
    };
    handled.ok = [];
    handled.hangRuns = 0;
    handled.cancelSignals = [];
  });

  afterEach(async () => {
    await Promise.all(workers.map((worker) => worker.close(true)));
    for (const name of ALL_JOBS.map((job) => job.name)) {
      const created = queue(name);
      await created.obliterate({ force: true });
      await created.close();
    }
    await producer.quit();
  });

  it("runs an enqueued job to completion inside its organization", async () => {
    const reporter = createFailedReporter({ emit });
    await startWorkers([okJob], { reporter });

    await queue(OK).add(OK, storedEnvelope(orgA.id, { n: 7 }), {
      jobId: "ok-1",
      attempts: 3,
    });

    await vi.waitFor(
      async () => expect(await stateOf(OK, "ok-1")).toBe("completed"),
      WAIT,
    );
    const job = await queue(OK).getJob("ok-1");
    expect(job?.returnvalue).toBe("completed");
    expect(handled.ok).toStrictEqual([
      { payload: { n: 7 }, organizationId: orgA.id },
    ]);
    expect(emitted).toStrictEqual([]);
  });

  it("retries a failing job up to its attempts and reports one jobs.failed after the last, then stamps it", async () => {
    const reporter = createFailedReporter({ emit });
    await startWorkers([flakyJob], { reporter });

    await queue(FLAKY).add(FLAKY, storedEnvelope(orgA.id, { n: 1 }), {
      jobId: "flaky-1",
      attempts: 3,
      backoff: { type: "fixed", delay: 10 },
    });

    await vi.waitFor(() => expect(emitted).toHaveLength(1), WAIT);
    await vi.waitFor(async () => {
      const job = await queue(FLAKY).getJob("flaky-1");
      expect(typeof (job?.data as JobEnvelope).failedReportedAt).toBe("string");
    }, WAIT);
    const job = await queue(FLAKY).getJob("flaky-1");
    expect(await job?.getState()).toBe("failed");
    expect(job?.attemptsMade).toBe(3);
    expect(emitted).toStrictEqual([
      [
        {
          organizationId: orgA.id,
          actorUserId: testId("user-1"),
          serviceMode: false,
        },
        { job: FLAKY, jobId: "flaky-1", attempts: 3, reason: "boom" },
      ],
    ]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(emitted).toHaveLength(1);
  });

  it("does not retry a non-retryable JobFailure and reports it once", async () => {
    const reporter = createFailedReporter({ emit });
    await startWorkers([fatalJob], { reporter });

    await queue(FATAL).add(FATAL, storedEnvelope(orgA.id, { n: 1 }), {
      jobId: "fatal-1",
      attempts: 3,
      backoff: { type: "fixed", delay: 10 },
    });

    await vi.waitFor(
      async () => expect(await stateOf(FATAL, "fatal-1")).toBe("failed"),
      WAIT,
    );
    const job = await queue(FATAL).getJob("fatal-1");
    expect(job?.attemptsMade).toBe(1);
    expect(job?.failedReason).toBe("not retryable");
    await vi.waitFor(() => expect(emitted).toHaveLength(1), WAIT);
    expect(emitted[0]?.[1]).toStrictEqual({
      job: FATAL,
      jobId: "fatal-1",
      attempts: 1,
      reason: "not retryable",
    });
  });

  it("does not retry an envelope whose payload does not match the job", async () => {
    await startWorkers([okJob]);

    await queue(OK).add(OK, storedEnvelope(orgA.id, { n: "seven" }), {
      jobId: "mismatch-1",
      attempts: 3,
      backoff: { type: "fixed", delay: 10 },
    });

    await vi.waitFor(
      async () => expect(await stateOf(OK, "mismatch-1")).toBe("failed"),
      WAIT,
    );
    const job = await queue(OK).getJob("mismatch-1");
    expect(job?.attemptsMade).toBe(1);
    expect(job?.failedReason).toBe("payload does not match jobs-test.ok v1");
    expect(handled.ok).toStrictEqual([]);
  });

  it("completes a job of a deleted organization without running the handler or reporting it", async () => {
    const reporter = createFailedReporter({ emit });
    const gone = await createOrganization({
      name: "Org Gone",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [],
    });
    await prisma.organization.delete({ where: { id: gone.id } });
    await startWorkers([okJob], { reporter });

    await queue(OK).add(OK, storedEnvelope(gone.id, { n: 1 }), {
      jobId: "gone-1",
      attempts: 3,
      backoff: { type: "fixed", delay: 10 },
    });

    await vi.waitFor(
      async () => expect(await stateOf(OK, "gone-1")).toBe("completed"),
      WAIT,
    );
    const job = await queue(OK).getJob("gone-1");
    expect(job?.returnvalue).toBe("skipped");
    expect(handled.ok).toStrictEqual([]);
    expect(emitted).toStrictEqual([]);
    expect(
      log.entries.filter(
        (entry) =>
          entry.level === "info" &&
          entry.message === "organization gone, job skipped",
      ),
    ).toHaveLength(1);
  });

  it("reports one jobs.failed for a job stalled past maxStalledCount", async () => {
    const reporter = createFailedReporter({ emit });
    const stallOptions = {
      reporter,
      lockDurationMs: 1000,
      stalledIntervalMs: 500,
    };
    await queue(HANG).add(HANG, storedEnvelope(orgA.id, { n: 1 }), {
      jobId: "hang-1",
      attempts: 3,
    });

    const [first] = await startWorkers([hangJob], stallOptions);
    await vi.waitFor(() => expect(handled.hangRuns).toBe(1), WAIT);
    await first?.close(true);
    const [second] = await startWorkers([hangJob], stallOptions);
    await vi.waitFor(() => expect(handled.hangRuns).toBe(2), LONG_WAIT);
    await second?.close(true);
    await startWorkers([hangJob], stallOptions);

    await vi.waitFor(() => expect(emitted).toHaveLength(1), LONG_WAIT);
    expect(await stateOf(HANG, "hang-1")).toBe("failed");
    expect(handled.hangRuns).toBe(2);
    expect(emitted[0]?.[0]).toStrictEqual({
      organizationId: orgA.id,
      actorUserId: testId("user-1"),
      serviceMode: false,
    });
    expect(emitted[0]?.[1]).toMatchObject({
      job: HANG,
      jobId: "hang-1",
      reason: "job stalled more than allowable limit",
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(emitted).toHaveLength(1);
  }, 40_000);

  it("reports an unstamped failed job once from the boot sweep and stamps it", async () => {
    const reporter = createFailedReporter({ emit });
    await startWorkers([fatalJob]);
    await queue(FATAL).add(FATAL, storedEnvelope(orgA.id, { n: 1 }), {
      jobId: "unreported-1",
      attempts: 1,
    });
    await vi.waitFor(
      async () => expect(await stateOf(FATAL, "unreported-1")).toBe("failed"),
      WAIT,
    );
    expect(emitted).toStrictEqual([]);

    const sweep = startFailedSweep(reporter, [queue(FATAL)], {
      intervalMs: 60_000,
      log,
    });
    await vi.waitFor(() => expect(emitted).toHaveLength(1), WAIT);
    sweep.stop();
    await vi.waitFor(async () => {
      const job = await queue(FATAL).getJob("unreported-1");
      expect(typeof (job?.data as JobEnvelope).failedReportedAt).toBe("string");
    }, WAIT);

    expect(emitted[0]?.[1]).toStrictEqual({
      job: FATAL,
      jobId: "unreported-1",
      attempts: 1,
      reason: "not retryable",
    });
    expect(await reporter.sweep([queue(FATAL)])).toBe(0);
    expect(emitted).toHaveLength(1);
  });

  it("aborts the running handler's ctx.signal on cancelAllJobs", async () => {
    const [worker] = await startWorkers([cancelJob]);
    await queue(CANCEL).add(CANCEL, storedEnvelope(orgA.id, { n: 1 }), {
      jobId: "cancel-1",
      attempts: 1,
    });
    await vi.waitFor(() => expect(handled.cancelSignals).toHaveLength(1), WAIT);
    expect(handled.cancelSignals[0]?.aborted).toBe(false);

    worker?.cancelAllJobs("worker shutdown timeout");

    await vi.waitFor(
      () => expect(handled.cancelSignals[0]?.aborted).toBe(true),
      WAIT,
    );
    await vi.waitFor(
      async () => expect(await stateOf(CANCEL, "cancel-1")).toBe("failed"),
      WAIT,
    );
  });

  it("processes nothing before run() and the job after it", async () => {
    const [worker] = await startWorkers([okJob], { autorun: false });
    await queue(OK).add(OK, storedEnvelope(orgA.id, { n: 3 }), {
      jobId: "idle-1",
      attempts: 1,
    });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(handled.ok).toStrictEqual([]);
    expect(await stateOf(OK, "idle-1")).toBe("waiting");

    worker?.run();

    await vi.waitFor(
      async () => expect(await stateOf(OK, "idle-1")).toBe("completed"),
      WAIT,
    );
    expect(handled.ok).toStrictEqual([
      { payload: { n: 3 }, organizationId: orgA.id },
    ]);
  });

  it("sets the queue's global concurrency from the job definition", async () => {
    await startWorkers([limitedJob]);

    const probe = new Queue(queueNameFor(LIMITED), {
      connection: producer,
      prefix,
    });
    try {
      expect(await probe.getGlobalConcurrency()).toBe(2);
    } finally {
      await probe.close();
    }
  });

  it("releases its Redis connections on close()", async () => {
    await queue(OK).getJobCounts();
    const before = await connectedClients();
    const started = await startWorkers([okJob, flakyJob]);
    await vi.waitFor(
      async () =>
        expect(await connectedClients()).toBeGreaterThanOrEqual(before + 4),
      WAIT,
    );

    await Promise.all(started.map((worker) => worker.close()));

    await vi.waitFor(
      async () => expect(await connectedClients()).toBe(before),
      { timeout: 2000, interval: 50 },
    );
  });
});
