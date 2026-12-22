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

const { receiverAddress } = vi.hoisted(() => ({
  receiverAddress: { port: 0 },
}));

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
      port: receiverAddress.port,
      path: url.pathname,
      method: options.method,
      headers: options.headers,
    });
  const safeFetch: typeof original.safeFetch = (url, init, policy) => {
    return original.safeFetch(url, init, policy, {
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      request: toReceiver as never,
    });
  };
  return { ...original, safeFetch };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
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
import { consumerConnection } from "@/features/jobs/runtime/connection";
import {
  createJobProcessor,
  createJobWorkers,
  organizationExists,
  type JobWorker,
} from "@/features/jobs/runtime/consumer";
import { createFailedReporter } from "@/features/jobs/runtime/failed-report";
import { queueNameFor } from "@/features/jobs/runtime/queue-names";
import {
  createWebhookEndpoint,
  rotateWebhookSecret,
  updateWebhookEndpoint,
} from "@/features/webhooks/services/commands/endpoint-commands";
import {
  deliveriesOf,
  ENDPOINT_A,
  ENDPOINT_C,
  ORG_A,
  ORG_B,
  PREVIOUS_SECRET,
  resetDeliveryWorld,
  SECRET,
  seedWebhookEndpoint,
} from "@/features/webhooks/__tests__/delivery-world-fixture";
import { postgresHarness } from "@/features/webhooks/__tests__/postgres-harness-fixture";
import {
  currentSession,
  seedWorld,
  signInAs,
  type World,
} from "@/features/webhooks/__tests__/webhooks-world-fixture";
import { moduleJobs } from "@/server-registry.generated";
import {
  enqueueJob,
  type JobDefinition,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { verifyWebhook } from "@/shared/lib/signing";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["uploads.deleted"],
};

const FAN_OUT = "webhooks.fan-out";
const DELIVER = "webhooks.deliver";
const LONG_AGO = new Date("2026-01-01T00:00:00.000Z");
const WAIT = { timeout: 10_000, interval: 50 };
const redisUrl = process.env.INTEGRATION_REDIS_URL;

let world: World;

async function auditRows(organizationId: string) {
  return prisma.auditLog.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoints next to audit-logs, uploads and api-keys", () => {
  it("creating an endpoint for uploads.deleted writes one audit log row without the secret", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint(INPUT);

    expect(result.success).toBe(true);
    const rows = await auditRows(world.orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "webhook.endpoint_created",
      entityId: result.data?.id,
      userId: world.alice.id,
      serviceMode: false,
    });
    expect(rows[0]?.newData).toEqual({
      host: "hooks.example.com",
      events: ["uploads.deleted"],
    });
    expect(await auditRows(world.orgB.id)).toEqual([]);
  });

  it("an endpoint takes the events of api-keys", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint({
      ...INPUT,
      events: ["api-keys.created", "api-keys.revoked", "api-keys.deleted"],
    });

    expect(result.success).toBe(true);
  });

  it("a confirmed change in service mode is marked in the audit log", async () => {
    await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

    await createWebhookEndpoint(INPUT, {
      serviceModeConfirmed: true,
      organizationId: world.orgA.id,
    });

    const rows = await auditRows(world.orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.serviceMode).toBe(true);
  });

  it("no audit log row holds a secret after a create, an update and a rotation", async () => {
    await signInAs(world.alice, world.orgA);
    const created = await createWebhookEndpoint(INPUT);
    const id = created.data?.id;

    await updateWebhookEndpoint({ id, description: "ERP 2" });
    const rotated = await rotateWebhookSecret({ id });

    expect(rotated.success).toBe(true);
    const rows = await auditRows(world.orgA.id);
    expect(rows.map(({ action }) => action).sort()).toEqual([
      "webhook.endpoint_created",
      "webhook.endpoint_updated",
      "webhook.secret_rotated",
    ]);
    expect(JSON.stringify(rows)).not.toContain("whsec_");
  });
});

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
  "webhook delivery of an api-keys event on real Postgres and Redis",
  () => {
    const received: Received[] = [];
    let receiver: http.Server;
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
        concurrency: { [FAN_OUT]: 5, [DELIVER]: 10 },
        reporter: createFailedReporter({
          emit: async () => {},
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
          response.writeHead(204).end();
        });
      });
      await new Promise<void>((resolve) => {
        receiver.listen(0, "127.0.0.1", resolve);
      });
      receiverAddress.port = (receiver.address() as AddressInfo).port;
    });

    beforeEach(async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
      world = await resetDeliveryWorld(postgresHarness);
      received.length = 0;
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
  },
);
