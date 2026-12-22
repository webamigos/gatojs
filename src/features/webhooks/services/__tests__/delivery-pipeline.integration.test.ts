import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";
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

const { sends, broken } = vi.hoisted(() => ({
  sends: { count: 0, port: 0 },
  broken: { fanOut: false },
}));

vi.mock("@/extension-points.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/extension-points.generated")>();
  return {
    ...original,
    extensionPoints: {
      ...original.extensionPoints,
      events: [
        ...original.extensionPoints.events,
        {
          key: "probe.blob",
          module: "probe",
          stability: "experimental",
          description: "A test event",
          webhook: true,
        },
      ],
    },
  };
});
vi.mock("@/server-registry.generated", async (importOriginal) => {
  const { z } = await import("zod");
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  // WHY: a module loaded while this factory runs keeps the original registry object,
  // so the test event is added to that object and not to a copy.
  (original.moduleEvents as unknown[]).push({
    module: "probe",
    value: { "probe.blob": z.object({ blob: z.string() }) },
  });
  return original;
});
vi.mock("@/shared/lib/outbound/safe-fetch", async (importOriginal) => {
  const { request } = await import("node:http");
  const original =
    await importOriginal<typeof import("@/shared/lib/outbound/safe-fetch")>();
  const toReceiver = (
    url: URL,
    options: { method: string; headers: Record<string, string> },
  ) =>
    request({
      host: "127.0.0.1",
      port: sends.port,
      path: url.pathname,
      method: options.method,
      headers: options.headers,
    });
  const safeFetch: typeof original.safeFetch = (url, init, policy) => {
    sends.count += 1;
    return original.safeFetch(url, init, policy, {
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      request: toReceiver as never,
    });
  };
  return { ...original, safeFetch };
});
vi.mock("@/features/webhooks/services/fan-out", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/features/webhooks/services/fan-out")
    >();
  const fanOutWebhookEvent: typeof original.fanOutWebhookEvent = async (
    payload,
    ctx,
  ) => {
    if (broken.fanOut) {
      throw new Error("db down");
    }
    return original.fanOutWebhookEvent(payload, ctx);
  };
  return { ...original, fanOutWebhookEvent };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { createApiKeyCommand } from "@/features/api-keys/services/commands/api-key-commands";
import { createOutboxRelay } from "@/features/jobs/outbox/relay";
import { retryFailedJob } from "@/features/jobs/runtime/admin-queue";
import { consumerConnection } from "@/features/jobs/runtime/connection";
import {
  createJobProcessor,
  createJobWorkers,
  organizationExists,
  type JobWorker,
} from "@/features/jobs/runtime/consumer";
import {
  createFailedReporter,
  type JobsFailedPayload,
} from "@/features/jobs/runtime/failed-report";
import { queueNameFor } from "@/features/jobs/runtime/queue-names";
import { moduleJobs } from "@/server-registry.generated";
import { emitEvent } from "@/shared/lib/events";
import {
  enqueueJob,
  type JobDefinition,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { verifyWebhook } from "@/shared/lib/signing";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import {
  attemptsOf,
  BODY_OF_EVENT,
  deliveriesOf,
  ENDPOINT_A,
  ENDPOINT_C,
  EVENT_ID,
  ORG_A,
  ORG_B,
  PREVIOUS_SECRET,
  resetDeliveryWorld,
  SECRET,
  seedWebhookEndpoint,
  seedWebhookEvent,
} from "../../__tests__/delivery-world-fixture";
import { signInAs, type World } from "../../__tests__/webhooks-world-fixture";

const FAN_OUT = "webhooks.fan-out";
const DELIVER = "webhooks.deliver";
const EVENT_OF_B = "0190a000-0000-7000-8000-000000000002";
const LONG_AGO = new Date("2026-01-01T00:00:00.000Z");
const WAIT = { timeout: 10_000, interval: 50 };
const emitProbeEvent = emitEvent as unknown as (
  origin: { organizationId: string; actorUserId: null },
  key: string,
  payload: { blob: string },
  options: { tx: unknown },
) => Promise<void>;
const redisUrl = process.env.INTEGRATION_REDIS_URL;

interface Received {
  headers: Record<string, string | undefined>;
  body: string;
}

function webhookJobs(): RegisteredJob[] {
  const definitions = moduleJobs.find(
    ({ module }) => (module as string) === "webhooks",
  )?.value as Record<string, JobDefinition> | undefined;
  if (definitions === undefined) {
    throw new Error("the server registry has no jobs of the webhooks module");
  }
  return [FAN_OUT, DELIVER].map((name) => ({
    name,
    module: "webhooks",
    definition: {
      ...definitions[name]!,
      backoff: { type: "fixed", delayMs: 1 },
    },
  }));
}

function outboxRows(job: string) {
  return withoutTenantScope("test: read the outbox", () =>
    prisma.jobOutbox.findMany({ where: { job } }),
  );
}

describe.skipIf(!redisUrl)(
  "webhook delivery on real Postgres and Redis",
  () => {
    const received: Received[] = [];
    const failures: JobsFailedPayload[] = [];
    const hanging: http.ServerResponse[] = [];
    let receiver: http.Server;
    let world: World;
    let prefix: string;
    let producer: Redis;
    let queues: Map<string, Queue>;
    let workers: JobWorker[];
    let relaying: Promise<void>;
    let stopped: boolean;

    async function relayUntilStopped(jobs: RegisteredJob[]): Promise<void> {
      const relay = createOutboxRelay({
        jobs,
        queue: {
          add: async (job, envelope, options) =>
            queues.get(job)?.add(job, envelope, options as JobsOptions),
        },
      });
      while (!stopped) {
        await relay.dispatchBatch();
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }

    async function startPipeline(): Promise<void> {
      const jobs = webhookJobs();
      queues = new Map(
        jobs.map(({ name }) => [
          name,
          new Queue(queueNameFor(name), { connection: producer, prefix }),
        ]),
      );
      workers = await createJobWorkers({
        jobs,
        processor: createJobProcessor({
          registry: { job: (name) => jobs.find((job) => job.name === name) },
          organizationExists,
          enqueueJob,
          timezone: "UTC",
        }),
        connection: consumerConnection({
          REDIS_URL: redisUrl ?? "",
          REDIS_PASSWORD: undefined,
        }),
        prefix,
        concurrency: Object.fromEntries(
          jobs.map(({ name, definition }) => [
            name,
            definition.concurrency ?? 1,
          ]),
        ),
        reporter: createFailedReporter({
          emit: async (_origin, payload) => {
            failures.push(payload);
          },
        }),
      });
      workers.forEach((worker) => worker.run());
      relaying = relayUntilStopped(jobs);
    }

    beforeAll(async () => {
      receiver = http.createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
          received.push({
            headers: request.headers as Received["headers"],
            body: Buffer.concat(chunks).toString("utf8"),
          });
          if (request.url === "/hang") {
            hanging.push(response);
            return;
          }
          response.writeHead(204).end();
        });
      });
      await new Promise<void>((resolve) => {
        receiver.listen(0, "127.0.0.1", resolve);
      });
      sends.port = (receiver.address() as AddressInfo).port;
    });

    beforeEach(async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      world = await resetDeliveryWorld(postgresHarness);
      received.length = 0;
      failures.length = 0;
      hanging.length = 0;
      sends.count = 0;
      broken.fanOut = false;
      stopped = false;
      prefix = `webhooks_${randomUUID().slice(0, 8)}_test`;
      producer = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queues = new Map();
      workers = [];
      relaying = Promise.resolve();
    });

    afterEach(async () => {
      stopped = true;
      await relaying;
      await Promise.all(workers.map((worker) => worker.close(true)));
      for (const queue of queues.values()) {
        await queue.obliterate({ force: true });
        await queue.close();
      }
      await producer.quit();
    });

    afterAll(async () => {
      await new Promise((resolve) => receiver.close(resolve));
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      await prisma.$disconnect();
    });

    it("a created API key reaches the endpoint of its organization only, signed", async () => {
      await seedWebhookEndpoint({
        events: ["api-keys.created"],
        createdAt: LONG_AGO,
      });
      await seedWebhookEndpoint({
        id: ENDPOINT_C,
        organizationId: ORG_B,
        secret: PREVIOUS_SECRET,
        events: ["api-keys.created"],
        createdAt: LONG_AGO,
      });
      await signInAs(world.alice, world.orgA);
      await startPipeline();

      const created = await createApiKeyCommand({
        name: "ERP",
        scopes: ["organization:read"],
      });

      expect(created.success).toBe(true);
      await vi.waitFor(async () => {
        expect(await deliveriesOf(ORG_A)).toMatchObject([
          { endpointId: ENDPOINT_A, status: "succeeded", attempts: 1 },
        ]);
      }, WAIT);
      expect(received).toHaveLength(1);
      expect(JSON.parse(received[0]?.body ?? "{}")).toEqual({
        id: received[0]?.headers["webhook-id"],
        type: "api-keys.created",
        timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
        organizationId: ORG_A,
        data: {
          apiKeyId: created.data?.id,
          name: "ERP",
          scopes: ["organization:read"],
        },
      });
      expect(
        verifyWebhook({
          secrets: [SECRET],
          headers: received[0]?.headers ?? {},
          body: received[0]?.body ?? "",
        }),
      ).toEqual({ ok: true });
      expect(await deliveriesOf(ORG_B)).toEqual([]);
      const jobs = [
        ...(await outboxRows(FAN_OUT)),
        ...(await outboxRows(DELIVER)),
      ];
      expect(jobs).toHaveLength(2);
      expect(JSON.stringify(jobs)).not.toContain("whsec_");
    });

    it("a receiver of B is called while five sends of A hang and fifteen more are due", async () => {
      await seedWebhookEndpoint({
        url: "https://hooks.example.com/hang",
        createdAt: LONG_AGO,
      });
      await seedWebhookEndpoint({
        id: ENDPOINT_C,
        organizationId: ORG_B,
        createdAt: LONG_AGO,
      });
      await seedWebhookEvent();
      await seedWebhookEvent({ id: EVENT_OF_B, organizationId: ORG_B });
      const due = await prisma.webhookDelivery.createManyAndReturn({
        data: [
          ...Array.from({ length: 20 }, (_unused, sequence) => ({
            organizationId: ORG_A,
            endpointId: ENDPOINT_A,
            eventId: EVENT_ID,
            sequence,
            nextAttemptAt: LONG_AGO,
          })),
          {
            organizationId: ORG_B,
            endpointId: ENDPOINT_C,
            eventId: EVENT_OF_B,
            nextAttemptAt: LONG_AGO,
          },
        ],
        select: { id: true, organizationId: true },
      });
      for (const { id, organizationId } of due) {
        await enqueueJob(
          { organizationId, actorUserId: null, serviceMode: false },
          DELIVER,
          { deliveryId: id, attempt: 1 },
          { jobKey: `${id}:1` },
        );
      }

      await startPipeline();

      await vi.waitFor(async () => {
        expect(await deliveriesOf(ORG_B)).toMatchObject([
          { endpointId: ENDPOINT_C, status: "succeeded", attempts: 1 },
        ]);
        expect(hanging).toHaveLength(5);
      }, WAIT);
      expect((await deliveriesOf(ORG_A)).map(({ status }) => status)).toEqual(
        Array.from({ length: 20 }, () => "pending"),
      );
      expect(
        received.filter(
          ({ body }) => JSON.parse(body).organizationId === ORG_B,
        ),
      ).toHaveLength(1);

      hanging.forEach((response) => response.writeHead(204).end());
      await vi.waitFor(async () => {
        const succeeded = (await deliveriesOf(ORG_A)).filter(
          ({ status }) => status === "succeeded",
        );
        expect(succeeded.length).toBeGreaterThanOrEqual(5);
      }, WAIT);
    });

    it("an oversized event keeps the write and fails its delivery without a call", async () => {
      await seedWebhookEndpoint({
        events: ["probe.blob"],
        createdAt: LONG_AGO,
      });

      await prisma.$transaction(async (tx) => {
        await tx.organization.update({
          where: { id: ORG_A },
          data: { name: "Renamed" },
        });
        await emitProbeEvent(
          { organizationId: ORG_A, actorUserId: null },
          "probe.blob",
          { blob: "x".repeat(60_000) },
          { tx },
        );
      });

      expect(
        await prisma.organization.findUnique({ where: { id: ORG_A } }),
      ).toMatchObject({ name: "Renamed" });
      const rows = await outboxRows(FAN_OUT);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.envelope).toMatchObject({
        payload: { type: "probe.blob", data: null, dataBytes: 60_011 },
      });
      expect(JSON.stringify(rows[0]?.envelope).length).toBeLessThan(65_536);

      await startPipeline();
      await vi.waitFor(async () => {
        expect(await deliveriesOf(ORG_A)).toMatchObject([
          {
            endpointId: ENDPOINT_A,
            status: "failed",
            lastError: "payload-too-large",
            attempts: 1,
          },
        ]);
      }, WAIT);
      expect(sends.count).toBe(0);
      expect(received).toEqual([]);
    });

    it("a fan-out that failed five times is delivered after an admin retries it", async () => {
      await seedWebhookEndpoint({ createdAt: LONG_AGO });
      broken.fanOut = true;
      await startPipeline();

      await enqueueJob(
        { organizationId: ORG_A, actorUserId: null, serviceMode: false },
        FAN_OUT,
        {
          eventId: EVENT_ID,
          type: "uploads.deleted",
          occurredAt: "2026-12-19T10:00:00.000Z",
          data: { uploadId: "up-1" },
        },
        { jobKey: "webhooks.fan-out:0190a000-0000-7000-8000-000000000001" },
      );

      await vi.waitFor(() => {
        expect(failures).toMatchObject([
          { job: "webhooks.fan-out", attempts: 5, reason: "db down" },
        ]);
      }, WAIT);
      expect(await deliveriesOf(ORG_A)).toEqual([]);
      expect(
        await prisma.webhookEvent.count({ where: { organizationId: ORG_A } }),
      ).toBe(0);

      broken.fanOut = false;
      expect(
        await retryFailedJob(
          {
            connection: consumerConnection({
              REDIS_URL: redisUrl ?? "",
              REDIS_PASSWORD: undefined,
            }),
            prefix,
          },
          FAN_OUT,
          failures[0]?.jobId ?? "",
        ),
      ).toEqual({ status: "retried" });

      await vi.waitFor(async () => {
        expect(await deliveriesOf(ORG_A)).toMatchObject([
          { endpointId: ENDPOINT_A, status: "succeeded" },
        ]);
      }, WAIT);
      expect(received.map(({ body }) => body)).toEqual([BODY_OF_EVENT]);
      const [delivery] = await deliveriesOf(ORG_A);
      expect(await attemptsOf(delivery?.id)).toHaveLength(1);
      expect(failures).toHaveLength(1);
    });
  },
);
