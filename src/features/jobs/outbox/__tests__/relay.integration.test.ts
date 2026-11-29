import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { JobEnvelope, RegisteredJob } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  createOutboxRelay,
  type QueueAddOptions,
  type QueueAdder,
} from "../relay";

const RENDER = "jobs-test.render";
const MAIL = "jobs-test.mail";
const TRACEPARENT = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

const renderJob: RegisteredJob = {
  name: RENDER,
  module: "jobs-test",
  definition: {
    scope: "organization",
    payload: z.object({ n: z.number() }),
    run: () => undefined,
  },
};

const mailJob: RegisteredJob = {
  name: MAIL,
  module: "jobs-test",
  definition: {
    scope: "organization",
    payload: z.object({ n: z.number() }),
    run: () => undefined,
    attempts: 1,
    backoff: { type: "fixed", delayMs: 1000 },
    retain: { completed: { ageSeconds: 60, count: 1 } },
  },
};

const DEFAULT_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { age: 86400, count: 1000 },
  removeOnFail: { age: 604800, count: 5000 },
};

interface AddCall {
  job: string;
  envelope: JobEnvelope;
  options: QueueAddOptions;
}

function recordingQueue(
  behaviour: (call: AddCall) => Promise<void> = async () => undefined,
): QueueAdder & { calls: AddCall[] } {
  const calls: AddCall[] = [];
  return {
    calls,
    async add(job, envelope, options) {
      const call = { job, envelope, options };
      calls.push(call);
      await behaviour(call);
      return { id: options.jobId };
    },
  };
}

function storedEnvelope(
  organizationId: string | null,
  n: number,
  trace: Prisma.InputJsonObject | null = null,
): Prisma.InputJsonObject {
  return {
    v: 1,
    organizationId,
    actorUserId: "user-1",
    serviceMode: false,
    cause: null,
    trace,
    failedReportedAt: null,
    payload: { n },
  };
}

function addedEnvelope(organizationId: string, n: number): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: "user-1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { n },
  };
}

interface RowInput {
  id?: string;
  organizationId?: string;
  job?: string;
  envelope?: Prisma.InputJsonObject;
  keyHash?: string | null;
  coalesceKey?: string | null;
  traceparent?: string | null;
  createdAt: Date;
  availableAt?: Date;
}

let orgA: { id: string };
let orgB: { id: string };

async function createRow(input: RowInput & { n?: number }) {
  const organizationId = input.organizationId ?? orgA.id;
  return prisma.jobOutbox.create({
    data: {
      ...(input.id === undefined ? {} : { id: input.id }),
      organizationId,
      job: input.job ?? RENDER,
      envelope: input.envelope ?? storedEnvelope(organizationId, input.n ?? 0),
      keyHash: input.keyHash ?? null,
      coalesceKey: input.coalesceKey ?? null,
      traceparent: input.traceparent ?? null,
      createdAt: input.createdAt,
      availableAt: input.availableAt ?? input.createdAt,
    },
  });
}

async function readRow(id: string) {
  return withoutTenantScope("test: read an outbox row", () =>
    prisma.jobOutbox.findUniqueOrThrow({ where: { id } }),
  );
}

function at(second: number): Date {
  return new Date(Date.UTC(2026, 0, 10, 10, 0, second));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("outbox relay on a real database", () => {
  it("adds rows in creation order with jobId = keyHash ?? id and marks them dispatched", async () => {
    const third = await createRow({ createdAt: at(3), n: 3, keyHash: "k-3" });
    const second = await createRow({ createdAt: at(2), n: 2 });
    const first = await createRow({ createdAt: at(1), n: 1, keyHash: "k-1" });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 3, dispatched: 3, failed: 0 });
    expect(
      queue.calls.map(({ job, envelope, options }) => [
        job,
        envelope,
        options.jobId,
      ]),
    ).toEqual([
      [RENDER, addedEnvelope(orgA.id, 1), "k-1"],
      [RENDER, addedEnvelope(orgA.id, 2), second.id],
      [RENDER, addedEnvelope(orgA.id, 3), "k-3"],
    ]);
    for (const row of [first, second, third]) {
      const stored = await readRow(row.id);
      expect(stored.dispatchedAt).toBeInstanceOf(Date);
      expect(stored.dispatchAttempts).toBe(0);
      expect(stored.lastError).toBeNull();
    }
  });

  it("breaks a createdAt tie by id", async () => {
    await createRow({
      id: "ffffffff-ffff-4fff-bfff-ffffffffffff",
      createdAt: at(1),
      n: 1,
    });
    await createRow({
      id: "00000000-0000-4000-8000-000000000000",
      createdAt: at(1),
      n: 2,
    });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([
      "00000000-0000-4000-8000-000000000000",
      "ffffffff-ffff-4fff-bfff-ffffffffffff",
    ]);
  });

  it("keeps the claim transaction open past Prisma's 5 s default while an add is slow", async () => {
    const row = await createRow({ createdAt: at(1), n: 1 });
    const queue = recordingQueue(() => sleep(5500));

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 1, dispatched: 1, failed: 0 });
    expect((await readRow(row.id)).dispatchedAt).toBeInstanceOf(Date);
  }, 20_000);

  it("never adds a row whose envelope organization differs from its column", async () => {
    const row = await createRow({
      createdAt: at(1),
      envelope: storedEnvelope(orgB.id, 1),
    });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(result).toMatchObject({ claimed: 1, dispatched: 0 });
    expect(await readRow(row.id)).toMatchObject({
      lastError: "envelope organization does not match the row",
      dispatchAttempts: 1,
      dispatchedAt: null,
    });
  });

  it("never adds a system envelope stored on an organization row", async () => {
    const row = await createRow({
      createdAt: at(1),
      envelope: storedEnvelope(null, 1),
    });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(await readRow(row.id)).toMatchObject({
      lastError: "envelope organization does not match the row",
      dispatchAttempts: 1,
      dispatchedAt: null,
    });
  });

  it("never adds a row whose envelope is not a v1 envelope", async () => {
    const row = await createRow({
      createdAt: at(1),
      envelope: { v: 2, organizationId: orgA.id, payload: { n: 1 } },
    });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(await readRow(row.id)).toMatchObject({
      lastError: "envelope does not match v1",
      dispatchAttempts: 1,
      dispatchedAt: null,
    });
  });

  it("adds the matching rows of a batch that also holds a mismatched one", async () => {
    await createRow({ createdAt: at(1), envelope: storedEnvelope(orgB.id, 1) });
    const good = await createRow({ createdAt: at(2), n: 2 });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([good.id]);
    expect((await readRow(good.id)).dispatchedAt).toBeInstanceOf(Date);
  });

  it("leaves a row of a job this worker does not know untouched", async () => {
    const row = await createRow({ createdAt: at(1), job: "other.unknown" });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(result).toEqual({ claimed: 0, dispatched: 0, failed: 0 });
    expect(await readRow(row.id)).toMatchObject({
      dispatchAttempts: 0,
      lastError: null,
      dispatchedAt: null,
    });
  });

  it("does not let older unknown-job rows starve a known one", async () => {
    await createRow({ createdAt: at(1), job: "other.unknown" });
    await createRow({ createdAt: at(2), job: "other.unknown" });
    const known = await createRow({ createdAt: at(3), n: 3 });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
      batchSize: 2,
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 1, dispatched: 1, failed: 0 });
    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([known.id]);
  });

  it("does not claim a row whose availableAt is in the future", async () => {
    const row = await createRow({
      createdAt: at(1),
      availableAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(result).toEqual({ claimed: 0, dispatched: 0, failed: 0 });
    expect((await readRow(row.id)).dispatchedAt).toBeNull();
  });

  it("records a failed add on its row and goes on with the batch", async () => {
    const first = await createRow({ createdAt: at(1), n: 1 });
    const second = await createRow({ createdAt: at(2), n: 2 });
    const third = await createRow({ createdAt: at(3), n: 3 });
    const queue = recordingQueue(async ({ envelope }) => {
      if (envelope.payload.n === 2) {
        throw new Error("redis down");
      }
    });

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 3, dispatched: 2, failed: 1 });
    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
    expect(await readRow(second.id)).toMatchObject({
      dispatchAttempts: 1,
      lastError: "redis down",
      dispatchedAt: null,
    });
    expect((await readRow(first.id)).dispatchedAt).toBeInstanceOf(Date);
    expect((await readRow(third.id)).dispatchedAt).toBeInstanceOf(Date);
  });

  it("retries a failed row on the next batch and counts every attempt", async () => {
    const row = await createRow({ createdAt: at(1), n: 1 });
    const failing = recordingQueue(async () => {
      throw new Error("redis down");
    });

    await createOutboxRelay({
      queue: failing,
      jobs: [renderJob],
    }).dispatchBatch();
    await createOutboxRelay({
      queue: failing,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(failing.calls).toHaveLength(2);
    expect(await readRow(row.id)).toMatchObject({
      dispatchAttempts: 2,
      lastError: "redis down",
      dispatchedAt: null,
    });
  });

  it("cuts a long add error to 500 characters", async () => {
    const row = await createRow({ createdAt: at(1), n: 1 });
    const queue = recordingQueue(async () => {
      throw new Error("x".repeat(600));
    });

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect((await readRow(row.id)).lastError).toBe("x".repeat(500));
  });

  it("never claims a dispatched row again", async () => {
    await createRow({ createdAt: at(1), n: 1 });
    const relay = createOutboxRelay({
      queue: recordingQueue(),
      jobs: [renderJob],
    });
    await relay.dispatchBatch();
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(queue.calls).toEqual([]);
    expect(result).toEqual({ claimed: 0, dispatched: 0, failed: 0 });
  });

  it("adds a coalesced row with deduplication keepLastIfActive and no ttl or delay", async () => {
    const row = await createRow({ createdAt: at(1), coalesceKey: "c-hash" });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls[0]?.options).toStrictEqual({
      jobId: row.id,
      ...DEFAULT_OPTIONS,
      deduplication: { id: "c-hash", keepLastIfActive: true },
    });
  });

  it("adds a row without a coalesceKey with no deduplication key", async () => {
    await createRow({ createdAt: at(1), keyHash: "k-1" });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls[0]?.options).toStrictEqual({
      jobId: "k-1",
      ...DEFAULT_OPTIONS,
    });
    expect(Object.keys(queue.calls[0]?.options ?? {})).not.toContain(
      "deduplication",
    );
  });

  it("maps the job's attempts, backoff and retention to the add options", async () => {
    const row = await createRow({ createdAt: at(1), job: MAIL });
    const queue = recordingQueue();

    await createOutboxRelay({
      queue,
      jobs: [renderJob, mailJob],
    }).dispatchBatch();

    expect(queue.calls[0]?.options).toStrictEqual({
      jobId: row.id,
      attempts: 1,
      backoff: { type: "fixed", delay: 1000 },
      removeOnComplete: { age: 60, count: 1 },
      removeOnFail: { age: 604800, count: 5000 },
    });
  });

  it("carries the row's traceparent into the envelope's trace", async () => {
    await createRow({ createdAt: at(1), n: 1, traceparent: TRACEPARENT });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls[0]?.envelope).toEqual({
      ...addedEnvelope(orgA.id, 1),
      trace: { traceparent: TRACEPARENT },
    });
  });

  it("keeps the stored tracestate next to the row's traceparent", async () => {
    await createRow({
      createdAt: at(1),
      traceparent: TRACEPARENT,
      envelope: storedEnvelope(orgA.id, 1, {
        traceparent: "00-11111111111111111111111111111111-2222222222222222-01",
        tracestate: "vendor=1",
      }),
    });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls[0]?.envelope.trace).toEqual({
      traceparent: TRACEPARENT,
      tracestate: "vendor=1",
    });
  });

  it("sends trace null for a row without a traceparent", async () => {
    await createRow({
      createdAt: at(1),
      envelope: storedEnvelope(orgA.id, 1, {
        traceparent: "00-11111111111111111111111111111111-2222222222222222-01",
      }),
    });
    const queue = recordingQueue();

    await createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch();

    expect(queue.calls[0]?.envelope.trace).toBeNull();
  });

  it("adds system rows across the tenant scope", async () => {
    const systemJob: RegisteredJob = {
      name: "jobs-test.sweep",
      module: "jobs-test",
      definition: {
        scope: "system",
        payload: z.object({}),
        run: () => undefined,
      },
    };
    const row = await withoutTenantScope("test: system outbox row", () =>
      prisma.jobOutbox.create({
        data: {
          organizationId: null,
          job: "jobs-test.sweep",
          envelope: storedEnvelope(null, 0),
          createdAt: at(1),
          availableAt: at(1),
        },
      }),
    );
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [systemJob],
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 1, dispatched: 1, failed: 0 });
    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([row.id]);
  });

  it("claims only batchSize rows, the oldest first", async () => {
    const oldest = await createRow({ createdAt: at(1), n: 1 });
    const middle = await createRow({ createdAt: at(2), n: 2 });
    const newest = await createRow({ createdAt: at(3), n: 3 });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
      batchSize: 2,
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 2, dispatched: 2, failed: 0 });
    expect(queue.calls.map(({ options }) => options.jobId)).toEqual([
      oldest.id,
      middle.id,
    ]);
    expect((await readRow(newest.id)).dispatchedAt).toBeNull();
  });

  it("claims rows of every organization in one batch", async () => {
    await createRow({ createdAt: at(1), n: 1 });
    await createRow({ organizationId: orgB.id, createdAt: at(2), n: 2 });
    const queue = recordingQueue();

    const result = await createOutboxRelay({
      queue,
      jobs: [renderJob],
    }).dispatchBatch();

    expect(result).toEqual({ claimed: 2, dispatched: 2, failed: 0 });
    expect(queue.calls.map(({ envelope }) => envelope.organizationId)).toEqual([
      orgA.id,
      orgB.id,
    ]);
  });
});

describe("two relays at once", () => {
  async function createRows(count: number): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const row = await createRow({ createdAt: at(index), n: index });
      ids.push(row.id);
    }
    return ids;
  }

  it("add every row exactly once", async () => {
    const ids = await createRows(50);
    const queue = recordingQueue(() => sleep(20));

    const results = await Promise.all([
      createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch(),
      createOutboxRelay({ queue, jobs: [renderJob] }).dispatchBatch(),
    ]);

    expect(queue.calls.map(({ options }) => options.jobId).sort()).toEqual(
      [...ids].sort(),
    );
    expect(results[0].claimed + results[1].claimed).toBe(50);
  });

  it("skip the rows the other relay holds instead of waiting for them", async () => {
    const ids = await createRows(50);
    const order: string[] = [];
    const queueFor = (relay: string) =>
      recordingQueue(async () => {
        order.push(relay);
        await sleep(20);
      });
    const queueA = queueFor("a");
    const queueB = queueFor("b");

    const [resultA, resultB] = await Promise.all([
      createOutboxRelay({
        queue: queueA,
        jobs: [renderJob],
        batchSize: 25,
      }).dispatchBatch(),
      createOutboxRelay({
        queue: queueB,
        jobs: [renderJob],
        batchSize: 25,
      }).dispatchBatch(),
    ]);

    expect(resultA.claimed).toBe(25);
    expect(resultB.claimed).toBe(25);
    expect(new Set(order.slice(0, 10))).toEqual(new Set(["a", "b"]));
    expect(
      [...queueA.calls, ...queueB.calls]
        .map(({ options }) => options.jobId)
        .sort(),
    ).toEqual([...ids].sort());
  });
});
