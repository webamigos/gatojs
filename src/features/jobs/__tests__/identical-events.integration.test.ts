import { randomUUID } from "node:crypto";
import { Queue, type JobsOptions } from "bullmq";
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
import { createEventBus, type EventBus } from "@/shared/lib/events/event-bus";
import type { RegisteredJob } from "@/shared/lib/jobs";
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { jobRuntime } from "../job-runtime";
import { createOutboxRelay } from "../outbox/relay";
import { consumerConnection } from "../runtime/connection";
import {
  createJobProcessor,
  createJobWorkers,
  organizationExists,
  type JobWorker,
} from "../runtime/consumer";
import { queueNameFor } from "../runtime/queue-names";

const JOB = "probe.record";
const RENAMED = "probe.renamed";
const WAIT = { timeout: 10_000, interval: 50 };
const redisUrl = process.env.INTEGRATION_REDIS_URL;

const handled: { organizationId: unknown; payload: unknown }[] = [];

const registry = createJobRegistry({
  jobs: [
    {
      module: "probe",
      value: {
        [JOB]: {
          scope: "organization",
          payload: z.object({ name: z.string() }),
          run: (payload: unknown, ctx: { organizationId?: string }) => {
            handled.push({ organizationId: ctx.organizationId, payload });
          },
        },
      },
    },
  ] as unknown as Parameters<typeof createJobRegistry>[0]["jobs"],
  schedules: [],
});

const enqueueJob = createJobEnqueuer({
  registry: () => registry,
  runtimes: () => [jobRuntime],
});

function busWith(jobKey?: () => string): EventBus {
  return createEventBus({
    core: {},
    events: [
      { module: "probe", value: { [RENAMED]: z.object({ name: z.string() }) } },
    ],
    subscribers: [
      {
        module: "probe",
        value: {
          [RENAMED]: {
            id: "probe.on-renamed",
            queued: {
              job: JOB,
              payload: (event: { payload: { name: string } }) => ({
                name: event.payload.name,
              }),
              ...(jobKey === undefined ? {} : { jobKey }),
            },
          },
        },
      },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
    enqueueJob,
  });
}

describe.skipIf(!redisUrl)(
  "identical organization events on real Postgres and Redis",
  () => {
    let organizationId: string;
    let producer: Redis;
    let queue: Queue;
    let workers: JobWorker[];
    let dispatch: () => Promise<unknown>;

    beforeEach(async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await resetDatabase();
      const owner = await createUser({ email: "owner@a.example" });
      const organization = await createOrganization({
        name: "Org A",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        members: [{ userId: owner.id, role: "owner" }],
      });
      organizationId = organization.id;
      handled.length = 0;
      const prefix = `events_${randomUUID().slice(0, 8)}_test`;
      producer = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queue = new Queue(queueNameFor(JOB), { connection: producer, prefix });
      const jobs = [registry.job(JOB) as RegisteredJob];
      const relay = createOutboxRelay({
        jobs,
        queue: {
          add: async (job, envelope, options) =>
            queue.add(job, envelope, options as JobsOptions),
        },
      });
      dispatch = () => relay.dispatchBatch();
      workers = await createJobWorkers({
        jobs,
        processor: createJobProcessor({
          registry,
          organizationExists,
          enqueueJob,
          timezone: "UTC",
        }),
        connection: consumerConnection({
          REDIS_URL: redisUrl ?? "",
          REDIS_PASSWORD: undefined,
        }),
        prefix,
        concurrency: { [JOB]: 1 },
      });
      workers.forEach((worker) => worker.run());
    });

    afterEach(async () => {
      await Promise.all(workers.map((worker) => worker.close(true)));
      await queue.obliterate({ force: true });
      await queue.close();
      await producer.quit();
    });

    afterAll(async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await prisma.$disconnect();
    });

    async function emitRenamed(bus: EventBus): Promise<void> {
      await bus.emit({ organizationId, actorUserId: null }, RENAMED, {
        name: "Acme",
      });
    }

    async function finishFirstJob(): Promise<void> {
      await dispatch();
      await vi.waitFor(async () => {
        expect(await queue.getCompletedCount()).toBe(1);
      }, WAIT);
      expect(handled).toEqual([{ organizationId, payload: { name: "Acme" } }]);
    }

    it("the same change repeated after its first job finished runs the handler again", async () => {
      const bus = busWith();
      await emitRenamed(bus);
      await finishFirstJob();

      await emitRenamed(bus);
      await dispatch();

      await vi.waitFor(async () => {
        expect(await queue.getCompletedCount()).toBe(2);
      }, WAIT);
      expect(handled).toEqual([
        { organizationId, payload: { name: "Acme" } },
        { organizationId, payload: { name: "Acme" } },
      ]);
    });

    it("the same change repeated after its outbox row was pruned runs the handler again", async () => {
      const bus = busWith();
      await emitRenamed(bus);
      await finishFirstJob();
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");

      await emitRenamed(bus);
      await dispatch();

      await vi.waitFor(async () => {
        expect(await queue.getCompletedCount()).toBe(2);
      }, WAIT);
      expect(handled).toHaveLength(2);
    });

    it("a declared jobKey still drops the repeated change", async () => {
      const bus = busWith(() => "renamed-acme");
      await emitRenamed(bus);
      await finishFirstJob();

      await emitRenamed(bus);

      expect(await dispatch()).toMatchObject({ claimed: 0 });
      expect(handled).toHaveLength(1);
    });
  },
);
