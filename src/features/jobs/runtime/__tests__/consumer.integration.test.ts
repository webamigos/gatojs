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
  organizationExists,
  type JobWorker,
} from "../consumer";
import {
  createFailedReporter,
  startFailedSweep,
  type EmitJobsFailed,
  type JobsFailedPayload,
} from "../failed-report";
import { queueNameFor } from "../queue-names";

const OK = "jobs-test.ok";
const FLAKY = "jobs-test.flaky";
const FATAL = "jobs-test.fatal";
const HANG = "jobs-test.hang";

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
};

type Run = (
  payload: Record<string, unknown>,
  ctx: { organizationId?: string },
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

const ALL_JOBS = [okJob, flakyJob, fatalJob, hangJob];

function storedEnvelope(
  organizationId: string,
  payload: Record<string, unknown>,
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: "user-1",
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

describe("organizationExists on a real database", () => {
  it("is true for an existing organization", async () => {
    expect(await organizationExists(orgA.id)).toBe(true);
  });

  it("is false for an id no organization has", async () => {
    expect(await organizationExists(randomUUID())).toBe(false);
  });

  it("is false for a deleted organization", async () => {
    const gone = await createOrganization({
      name: "Org Gone",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [],
    });
    await prisma.organization.delete({ where: { id: gone.id } });

    expect(await organizationExists(gone.id)).toBe(false);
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
    outboxId: "outbox-1",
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
    } = {},
  ): Promise<JobWorker[]> {
    const processor = createJobProcessor({
      registry: { job: (name) => ALL_JOBS.find((job) => job.name === name) },
      organizationExists,
      enqueueJob: noEnqueue,
      timezone: "UTC",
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
      ...options,
    });
    workers.push(...started);
    for (const worker of started) {
      worker.run();
    }
    return started;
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
        { organizationId: orgA.id, actorUserId: "user-1", serviceMode: false },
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
      actorUserId: "user-1",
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
});
