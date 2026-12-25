import { randomUUID } from "node:crypto";
import { createElement } from "react";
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

vi.hoisted(() => {
  process.env.SMTP_URL = "smtp://127.0.0.1:1025";
  delete process.env.MAIL_PROVIDER;
  delete process.env.RESEND_API_KEY;
});

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));

vi.mock("nodemailer", () => ({ default: { createTransport } }));

import { defineEmail, MailTransportError, sendEmail } from "@/shared/lib/mail";
import { useMailTransport } from "@/shared/lib/mail/testing";
import type { RegisteredJob } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { redisClientListFilter } from "@/test/integration/redis-url";
import { jobs } from "../jobs";
import { createOutboxRelay, type QueueAdder } from "../outbox/relay";
import { consumerConnection } from "../runtime/connection";
import {
  createJobProcessor,
  createJobWorkers,
  organizationExists,
  type JobWorker,
} from "../runtime/consumer";
import { queueNameFor } from "../runtime/queue-names";

const greeting = defineEmail({
  id: "test.greeting",
  props: z.object({ name: z.string() }),
  subject: ({ props }) => `Hello ${props.name}`,
  render: ({ props }) => createElement("p", null, `Hello ${props.name}`),
});

const MAIL_JOB: RegisteredJob = {
  name: "jobs.send-mail",
  module: "jobs",
  definition: jobs["jobs.send-mail"],
};

const RETRYING_MAIL_JOB: RegisteredJob = {
  name: "jobs.send-mail",
  module: "jobs",
  definition: {
    ...jobs["jobs.send-mail"],
    attempts: 2,
    backoff: { type: "fixed", delayMs: 50 },
  },
};

let orgA: { id: string };
let orgB: { id: string };

function queuedMail(
  organizationId: string,
  extra: Record<string, unknown> = {},
) {
  return sendEmail({
    template: greeting,
    to: "ann@example.com",
    props: { name: "Ann" },
    locale: "en",
    delivery: "queued",
    organizationId,
    ...extra,
  } as never);
}

function outboxRows(organizationId: string) {
  return prisma.jobOutbox.findMany({ where: { organizationId } });
}

// WHY: Prisma fills available_at from the host clock and the relay compares it with now() of the
// database, which can run behind. This moves the rows to the database clock and keeps their delay.
async function moveOutboxToDatabaseClock(): Promise<void> {
  await prisma.$executeRaw`
    UPDATE job_outbox SET available_at = now() + (available_at - created_at)`;
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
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

describe("queued mail and the transactional outbox", () => {
  it("writes no outbox row when the surrounding transaction rolls back", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        const result = await queuedMail(orgA.id, { tx });
        expect(result).toEqual({ ok: true, queued: true, id: null });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    expect(await outboxRows(orgA.id)).toHaveLength(0);
  });

  it("writes one jobs.send-mail row when the surrounding transaction commits", async () => {
    await prisma.$transaction(async (tx) => {
      await queuedMail(orgA.id, { tx });
    });

    const rows = await outboxRows(orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job: "jobs.send-mail",
      organizationId: orgA.id,
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("writes one row for a queued mail without a transaction", async () => {
    const result = await queuedMail(orgA.id);

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(await outboxRows(orgA.id)).toHaveLength(1);
  });

  it("writes one row for the same idempotency key sent twice", async () => {
    await queuedMail(orgA.id, { idempotencyKey: "invoice-42" });
    const second = await queuedMail(orgA.id, { idempotencyKey: "invoice-42" });

    expect(second).toEqual({ ok: true, queued: true, id: null });
    expect(await outboxRows(orgA.id)).toHaveLength(1);
  });

  it("keeps another organization's outbox empty and stores only the sender's organization in the envelope", async () => {
    await queuedMail(orgA.id);

    expect(await outboxRows(orgB.id)).toEqual([]);
    const [row] = await outboxRows(orgA.id);
    const envelope = row?.envelope as {
      organizationId: string;
      actorUserId: string | null;
      serviceMode: boolean;
    };
    expect(envelope.organizationId).toBe(orgA.id);
    expect(envelope.actorUserId).toBeNull();
    expect(envelope.serviceMode).toBe(false);
    expect(JSON.stringify(row?.envelope)).not.toContain(orgB.id);
  });

  it("scopes the same idempotency key per organization", async () => {
    await queuedMail(orgA.id, { idempotencyKey: "invoice-42" });
    await queuedMail(orgB.id, { idempotencyKey: "invoice-42" });

    expect(await outboxRows(orgA.id)).toHaveLength(1);
    expect(await outboxRows(orgB.id)).toHaveLength(1);
  });

  it("stores a system mail without an organization", async () => {
    await queuedMail(undefined as never, { organizationId: undefined });

    const rows = await withoutTenantScope("test: read system outbox rows", () =>
      prisma.jobOutbox.findMany({ where: { job: "jobs.send-system-mail" } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.organizationId).toBeNull();
  });

  it("falls back to direct delivery for a 70,000 byte message with delivery auto", async () => {
    const result = await sendEmail({
      subject: "Big",
      trustedHtml: `<p>${"a".repeat(70_000)}</p>`,
      to: "ann@example.com",
      organizationId: orgA.id,
    } as never);

    expect(result).toMatchObject({ ok: true, queued: false });
    expect(await outboxRows(orgA.id)).toHaveLength(0);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("fails with mail.too-large for a 70,000 byte message when queued", async () => {
    const result = await sendEmail({
      subject: "Big",
      trustedHtml: `<p>${"a".repeat(70_000)}</p>`,
      to: "ann@example.com",
      organizationId: orgA.id,
      delivery: "queued",
    } as never);

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(await outboxRows(orgA.id)).toHaveLength(0);
  });
});

const redisUrl = process.env.INTEGRATION_REDIS_URL;

describe.skipIf(!redisUrl)(
  "queued mail through the relay and a worker on real Redis",
  () => {
    let prefix: string;
    let producer: Redis;
    let queue: Queue;
    let workers: JobWorker[];

    const adder = (): QueueAdder => ({
      add: (job, envelope, options) => queue.add(job, envelope, options),
    });

    async function startWorker(job: RegisteredJob = MAIL_JOB): Promise<void> {
      const processor = createJobProcessor({
        registry: {
          job: (name) => (name === job.name ? job : undefined),
        },
        organizationExists,
        enqueueJob: async () => ({ outboxId: "unused", duplicate: false }),
        timezone: "UTC",
      });
      const started = await createJobWorkers({
        jobs: [job],
        processor,
        connection: consumerConnection({
          REDIS_URL: redisUrl ?? "",
          REDIS_PASSWORD: undefined,
        }),
        prefix,
        concurrency: {},
      });
      workers.push(...started);
      for (const worker of started) {
        worker.run();
      }
    }

    beforeEach(() => {
      prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
      producer = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
      queue = new Queue(queueNameFor(MAIL_JOB.name), {
        connection: producer,
        prefix,
      });
      workers = [];
    });

    afterEach(async () => {
      await Promise.all(workers.map((worker) => worker.close(true)));
      await queue.obliterate({ force: true });
      await queue.close();
      await producer.quit();
    });

    it("sends the mail exactly once and does not send again on a second relay pass", async () => {
      expect(redisClientListFilter(redisUrl ?? "")).toContain("db=");
      await queuedMail(orgA.id, { idempotencyKey: "invoice-42" });
      await moveOutboxToDatabaseClock();
      const relay = createOutboxRelay({ queue: adder(), jobs: [MAIL_JOB] });

      const first = await relay.dispatchBatch();
      expect(first).toMatchObject({ claimed: 1, dispatched: 1, failed: 0 });
      await startWorker();
      await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(1), {
        timeout: 15_000,
        interval: 50,
      });

      const second = await relay.dispatchBatch();
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(second).toMatchObject({ claimed: 0, dispatched: 0 });
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
        from: { name: "Gato Test", address: "noreply@example.com" },
        to: "ann@example.com",
        subject: "Hello Ann",
      });
    });

    it("queues the job with five attempts, exponential backoff and the retention window", async () => {
      await queuedMail(orgA.id);
      await moveOutboxToDatabaseClock();
      await createOutboxRelay({
        queue: adder(),
        jobs: [MAIL_JOB],
      }).dispatchBatch();

      const [stored] = await queue.getJobs([
        "waiting",
        "delayed",
        "prioritized",
      ]);

      expect(stored?.opts).toMatchObject({
        attempts: 5,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 604800 },
      });
    });

    it("ends a permanently refused mail in the failed set after one attempt", async () => {
      const transportSend = vi.fn().mockRejectedValue(
        new MailTransportError("rejected", {
          permanent: true,
          status: "550",
        }),
      );
      const transport = useMailTransport({ id: "rec", send: transportSend });
      try {
        await queuedMail(orgA.id);
        await moveOutboxToDatabaseClock();
        await createOutboxRelay({
          queue: adder(),
          jobs: [RETRYING_MAIL_JOB],
        }).dispatchBatch();
        await startWorker(RETRYING_MAIL_JOB);

        await vi.waitFor(
          async () => expect(await queue.getFailedCount()).toBe(1),
          { timeout: 15_000, interval: 50 },
        );
        await new Promise((resolve) => setTimeout(resolve, 500));
      } finally {
        transport.restore();
      }

      const [failed] = await queue.getFailed();
      expect(failed?.attemptsMade).toBe(1);
      expect(failed?.failedReason).toContain(
        "queued mail refused: mail.provider-failed (550): rejected",
      );
      expect(transportSend).toHaveBeenCalledTimes(1);
    });

    it("makes two attempts with the same job id for a transient failure when the job allows two", async () => {
      const transportSend = vi
        .fn()
        .mockRejectedValue(new Error("socket hang up"));
      const transport = useMailTransport({ id: "rec", send: transportSend });
      try {
        await queuedMail(orgA.id);
        await moveOutboxToDatabaseClock();
        await createOutboxRelay({
          queue: adder(),
          jobs: [RETRYING_MAIL_JOB],
        }).dispatchBatch();
        await startWorker(RETRYING_MAIL_JOB);

        await vi.waitFor(
          async () => expect(await queue.getFailedCount()).toBe(1),
          { timeout: 15_000, interval: 50 },
        );
      } finally {
        transport.restore();
      }

      const [failed] = await queue.getFailed();
      expect(failed?.attemptsMade).toBe(2);
      expect(transportSend).toHaveBeenCalledTimes(2);
      const firstContext = transportSend.mock.calls[0]?.[1];
      const secondContext = transportSend.mock.calls[1]?.[1];
      expect(firstContext.attempt).toBe(1);
      expect(secondContext.attempt).toBe(2);
      expect(firstContext.idempotencyKey).toBe(failed?.id);
      expect(secondContext.idempotencyKey).toBe(failed?.id);
      expect(firstContext.signal).toBeInstanceOf(AbortSignal);
    });
  },
);
