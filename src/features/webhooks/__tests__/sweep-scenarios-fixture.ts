import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { jobs } from "../jobs";
import { recoverStalledDeliveries } from "../services/recover";
import {
  asSystemJob,
  atTime,
  DELIVERY,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  ENDPOINT_D,
  endpointState,
  enqueuedJobs,
  enqueuedOrigins,
  ORG_A,
  ORG_B,
  OTHER_DELIVERY,
  resetDeliveryWorld,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  systemContext,
  type DeliveryHarness,
} from "./delivery-world-fixture";
import { queueProbe } from "./queue-probe-fixture";

const OLD_EVENT = "0190a000-0000-7000-8000-000000000011";
const RESENT_EVENT = "0190a000-0000-7000-8000-000000000012";
const PENDING_EVENT = "0190a000-0000-7000-8000-000000000013";
const FRESH_EVENT = "0190a000-0000-7000-8000-000000000014";
const FOREIGN_EVENT = "0190a000-0000-7000-8000-000000000015";
const OLD_DELIVERY = "0190a000-0000-7000-8000-00000000d011";
const RESENT_DELIVERY = "0190a000-0000-7000-8000-00000000d012";
const PENDING_DELIVERY = "0190a000-0000-7000-8000-00000000d013";
const FRESH_DELIVERY = "0190a000-0000-7000-8000-00000000d014";
const FOREIGN_DELIVERY = "0190a000-0000-7000-8000-00000000d015";
const OLD_TEST_DELIVERY = "0190a000-0000-7000-8000-00000000d016";

function recover(
  options: { stalledForMs?: number; signal?: AbortSignal } = {},
) {
  const { stalledForMs = 600_000, signal } = options;
  return asSystemJob(() =>
    recoverStalledDeliveries({ stalledForMs }, systemContext({ signal })),
  );
}

export async function prune(signal?: AbortSignal): Promise<void> {
  const job = jobs["webhooks.prune"];
  await asSystemJob(async () =>
    job.run(job.payload.parse({ days: 30 }), {
      ...systemContext({ signal }),
      enqueuedAt: new Date(),
    }),
  );
}

export function loggedBy(logs: LogCapture, wanted: string) {
  return logs.records
    .filter(({ message }) => message === wanted)
    .map(({ level, attributes }) => ({ level, attributes }));
}

async function seedAttempt(
  deliveryId: string,
  startedAt: string,
  organizationId = ORG_A,
): Promise<void> {
  await prisma.webhookAttempt.create({
    data: {
      organizationId,
      deliveryId,
      number: 1,
      startedAt: new Date(startedAt),
      durationMs: 10,
      statusCode: 204,
    },
  });
}

async function logOf(organizationId: string) {
  const where = { organizationId };
  const [events, deliveries, attempts] = await Promise.all([
    prisma.webhookEvent.findMany({ where }),
    prisma.webhookDelivery.findMany({ where }),
    prisma.webhookAttempt.findMany({ where }),
  ]);
  return {
    events: events.map(({ id }) => id).sort(),
    deliveries: deliveries.map(({ id }) => id).sort(),
    attempts: attempts.map(({ deliveryId }) => deliveryId).sort(),
  };
}

export function describeRecover(harness: DeliveryHarness): void {
  describe(`recoverStalledDeliveries on ${harness.store}`, () => {
    let logs: LogCapture;

    beforeEach(async () => {
      await resetDeliveryWorld(harness);
      atTime("2026-12-19T10:11:00.000Z");
      logs = captureLogs();
    });

    afterEach(() => {
      logs.restore();
      vi.useRealTimers();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it("requeues the next attempt of a stalled delivery once", async () => {
      await seedPendingDelivery({ attempts: 2 });

      expect(await recover()).toEqual({ requeued: 1 });

      expect(enqueuedJobs()).toEqual([
        {
          organizationId: ORG_A,
          name: "webhooks.deliver",
          payload: { deliveryId: DELIVERY, attempt: 3 },
          jobKey:
            "0190a000-0000-7000-8000-00000000d001:3:recovered:1797674400000",
          delayMs: 0,
          inTransaction: true,
        },
      ]);
      expect(await deliveryRow()).toMatchObject({
        status: "pending",
        attempts: 2,
        nextAttemptAt: new Date("2026-12-19T10:11:00.000Z"),
      });
      expect(await recover()).toEqual({ requeued: 0 });
      expect(enqueuedJobs()).toHaveLength(1);
    });

    it("enqueues in the name of nobody and outside service mode", async () => {
      await seedPendingDelivery();

      await recover();

      expect(enqueuedOrigins()).toEqual([
        {
          name: "webhooks.deliver",
          origin: {
            organizationId: ORG_A,
            actorUserId: null,
            serviceMode: false,
          },
        },
      ]);
    });

    it("runs as the job webhooks.recover", async () => {
      await seedPendingDelivery();
      const job = jobs["webhooks.recover"];

      const result = await asSystemJob(async () =>
        job.run(job.payload.parse({ stalledForMs: 600_000 }), {
          ...systemContext(),
          enqueuedAt: new Date(),
        }),
      );

      expect(result).toEqual({ requeued: 1 });
    });

    it("logs how many deliveries it requeued and how many organizations it visited", async () => {
      await seedPendingDelivery();
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
      await seedWebhookDelivery({
        id: OTHER_DELIVERY,
        organizationId: ORG_B,
        endpointId: ENDPOINT_C,
        eventId: null,
        status: "succeeded",
      });

      await recover();

      expect(loggedBy(logs, "stalled webhook deliveries requeued")).toEqual([
        { level: "info", attributes: { requeued: 1, organizations: 1 } },
      ]);
    });

    it("changes nothing once its signal is aborted", async () => {
      await seedPendingDelivery();
      const signal = AbortSignal.abort(new Error("worker stops"));

      await expect(recover({ signal })).rejects.toThrow("worker stops");

      expect(await deliveryRow()).toMatchObject({
        nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      });
      expect(enqueuedJobs()).toEqual([]);
    });

    it("takes the 500 longest waiting deliveries of an organization in one run", async () => {
      await seedWebhookEndpoint();
      await prisma.webhookDelivery.createMany({
        data: Array.from({ length: 500 }, () => ({
          organizationId: ORG_A,
          endpointId: ENDPOINT_A,
          eventId: null,
          status: "pending",
          nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
        })),
      });
      await seedWebhookDelivery({
        eventId: null,
        nextAttemptAt: new Date("2026-12-19T09:00:00.000Z"),
      });

      expect(await recover()).toEqual({ requeued: 500 });

      expect(enqueuedJobs()).toHaveLength(500);
      expect(enqueuedJobs()).toContainEqual(
        expect.objectContaining({
          payload: { deliveryId: DELIVERY, attempt: 1 },
        }),
      );
    }, 60_000);

    it("requeues the deliveries of every organization, each in its own", async () => {
      await seedPendingDelivery();
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
      await seedWebhookDelivery({
        id: OTHER_DELIVERY,
        organizationId: ORG_B,
        endpointId: ENDPOINT_C,
        eventId: null,
      });

      expect(await recover()).toEqual({ requeued: 2 });

      expect(
        enqueuedJobs()
          .map(({ organizationId, payload }) => [
            organizationId,
            (payload as { deliveryId: string }).deliveryId,
          ])
          .sort(),
      ).toEqual([
        [ORG_A, DELIVERY],
        [ORG_B, OTHER_DELIVERY],
      ]);
    });

    it.each(["succeeded", "failed", "canceled"])(
      "leaves a delivery that is %s",
      async (status) => {
        await seedPendingDelivery({ status });

        expect(await recover()).toEqual({ requeued: 0 });
        expect(enqueuedJobs()).toEqual([]);
      },
    );

    it.each([
      ["due 5 minutes ago", "2026-12-19T10:06:00.000Z"],
      ["due exactly 10 minutes ago", "2026-12-19T10:01:00.000Z"],
      ["due tomorrow", "2026-12-20T10:00:00.000Z"],
    ])("leaves a delivery %s", async (_label, nextAttemptAt) => {
      await seedPendingDelivery({ nextAttemptAt: new Date(nextAttemptAt) });

      expect(await recover()).toEqual({ requeued: 0 });
      expect(enqueuedJobs()).toEqual([]);
    });

    it("uses the given time, not a fixed one", async () => {
      await seedPendingDelivery({
        nextAttemptAt: new Date("2026-12-19T10:06:00.000Z"),
      });

      expect(await recover({ stalledForMs: 60_000 })).toEqual({ requeued: 1 });
    });

    it("leaves a delivery whose lease is live", async () => {
      await seedPendingDelivery({
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:11:30.000Z"),
      });
      const before = await deliveryRow();

      expect(await recover()).toEqual({ requeued: 0 });
      expect(await deliveryRow()).toEqual(before);
    });

    it("keeps the delivery stalled when the enqueue fails", async () => {
      await seedPendingDelivery();
      queueProbe.failure = new Error("queue down");

      await expect(recover()).rejects.toThrow("queue down");

      expect(await deliveryRow()).toMatchObject({
        nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      });
      queueProbe.failure = null;
      expect(await recover()).toEqual({ requeued: 1 });
    });

    it("of two simultaneous sweeps enqueues one job", async () => {
      await seedPendingDelivery();

      const results = await Promise.all([recover(), recover()]);

      expect(results.map(({ requeued }) => requeued).sort()).toEqual([0, 1]);
      expect(enqueuedJobs().map(({ jobKey }) => jobKey)).toEqual([
        "0190a000-0000-7000-8000-00000000d001:1:recovered:1797674400000",
      ]);
    });
  });
}

export function describePrune(harness: DeliveryHarness): void {
  describe(`webhooks.prune on ${harness.store}`, () => {
    let logs: LogCapture;

    beforeEach(async () => {
      await resetDeliveryWorld(harness);
      atTime("2027-01-20T00:00:00.000Z");
      logs = captureLogs();
    });

    afterEach(() => {
      logs.restore();
      vi.useRealTimers();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    async function seedLogged(
      eventId: string,
      deliveryId: string,
      createdAt: string,
      delivery: Parameters<typeof seedWebhookDelivery>[0] = {},
      organizationId = ORG_A,
    ): Promise<void> {
      await seedWebhookEvent({
        id: eventId,
        organizationId,
        createdAt: new Date(createdAt),
        occurredAt: new Date(createdAt),
      });
      await seedWebhookDelivery({
        id: deliveryId,
        organizationId,
        eventId,
        status: "succeeded",
        nextAttemptAt: null,
        createdAt: new Date(createdAt),
        ...delivery,
      });
      await seedAttempt(deliveryId, createdAt, organizationId);
    }

    it("deletes the log from before 30 days ago in every organization", async () => {
      await seedWebhookEndpoint();
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
      await seedLogged(OLD_EVENT, OLD_DELIVERY, "2026-12-20T23:59:59.999Z");
      await seedLogged(FRESH_EVENT, FRESH_DELIVERY, "2026-12-21T00:00:00.000Z");
      await seedLogged(
        FOREIGN_EVENT,
        FOREIGN_DELIVERY,
        "2026-12-01T10:00:00.000Z",
        { endpointId: ENDPOINT_C },
        ORG_B,
      );

      await prune();

      expect(await logOf(ORG_A)).toEqual({
        events: [FRESH_EVENT],
        deliveries: [FRESH_DELIVERY],
        attempts: [FRESH_DELIVERY],
      });
      expect(await logOf(ORG_B)).toEqual({
        events: [],
        deliveries: [],
        attempts: [],
      });
      expect(loggedBy(logs, "webhook log pruned")).toEqual([
        { level: "info", attributes: { deliveries: 2, events: 2 } },
      ]);
    });

    it("keeps a recent event that has no delivery", async () => {
      await seedWebhookEvent({
        id: FRESH_EVENT,
        createdAt: new Date("2027-01-10T10:00:00.000Z"),
      });

      await prune();

      expect((await logOf(ORG_A)).events).toEqual([FRESH_EVENT]);
    });

    it("deletes nothing once its signal is aborted", async () => {
      await seedWebhookEndpoint();
      await seedLogged(OLD_EVENT, OLD_DELIVERY, "2026-12-01T10:00:00.000Z");

      await expect(
        prune(AbortSignal.abort(new Error("worker stops"))),
      ).rejects.toThrow("worker stops");

      expect(await logOf(ORG_A)).toEqual({
        events: [OLD_EVENT],
        deliveries: [OLD_DELIVERY],
        attempts: [OLD_DELIVERY],
      });
    });

    it("clears no previous secret once its signal is aborted", async () => {
      await seedWebhookEndpoint({
        previousSecretCiphertext: "expired-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-19T10:00:00.000Z"),
      });

      await expect(
        prune(AbortSignal.abort(new Error("worker stops"))),
      ).rejects.toThrow("worker stops");

      expect(await endpointState()).toMatchObject({
        previousSecretCiphertext: "expired-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-19T10:00:00.000Z"),
      });
    });

    it("deletes an old test message, which has no event", async () => {
      await seedWebhookEndpoint();
      await seedWebhookDelivery({
        id: OLD_TEST_DELIVERY,
        eventId: null,
        status: "succeeded",
        createdAt: new Date("2026-12-01T10:00:00.000Z"),
      });

      await prune();

      expect((await logOf(ORG_A)).deliveries).toEqual([]);
    });

    it("keeps an old event with a recent resend and the resend", async () => {
      await seedWebhookEndpoint();
      await seedLogged(RESENT_EVENT, OLD_DELIVERY, "2026-12-01T10:00:00.000Z");
      await seedWebhookDelivery({
        id: RESENT_DELIVERY,
        eventId: RESENT_EVENT,
        sequence: 1,
        status: "succeeded",
        createdAt: new Date("2027-01-10T10:00:00.000Z"),
      });

      await prune();

      const log = await logOf(ORG_A);
      expect(log.events).toEqual([RESENT_EVENT]);
      expect(log.deliveries).toContain(RESENT_DELIVERY);
    });

    it("keeps an old event with a pending delivery and the delivery", async () => {
      await seedWebhookEndpoint();
      await seedLogged(
        PENDING_EVENT,
        PENDING_DELIVERY,
        "2026-12-01T10:00:00.000Z",
        { status: "pending" },
      );

      await prune();

      expect(await logOf(ORG_A)).toMatchObject({
        events: [PENDING_EVENT],
        deliveries: [PENDING_DELIVERY],
      });
    });

    it("clears a previous secret that has expired and keeps a valid one", async () => {
      vi.setSystemTime(new Date("2027-01-20T03:45:00.000Z"));
      await seedWebhookEndpoint({
        previousSecretCiphertext: "expired-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-19T10:00:00.000Z"),
      });
      await seedWebhookEndpoint({
        id: ENDPOINT_B,
        previousSecretCiphertext: "valid-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-20T10:00:00.000Z"),
      });
      await seedWebhookEndpoint({ id: ENDPOINT_D });
      await seedWebhookEndpoint({
        id: ENDPOINT_C,
        organizationId: ORG_B,
        previousSecretCiphertext: "expired-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-19T10:00:00.000Z"),
      });
      const current = await endpointState();

      await prune();

      expect(await endpointState(ENDPOINT_A)).toMatchObject({
        secretCiphertext: current.secretCiphertext,
        previousSecretCiphertext: null,
        previousSecretExpiresAt: null,
      });
      expect(await endpointState(ENDPOINT_B)).toMatchObject({
        previousSecretCiphertext: "valid-ciphertext",
        previousSecretExpiresAt: new Date("2027-01-20T10:00:00.000Z"),
      });
      expect(await endpointState(ENDPOINT_C, ORG_B)).toMatchObject({
        previousSecretCiphertext: null,
        previousSecretExpiresAt: null,
      });
    });
  });
}
