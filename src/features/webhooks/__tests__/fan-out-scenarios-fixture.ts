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
import { jobs } from "../jobs";
import { fanOutWebhookEvent } from "../services/fan-out";
import {
  answer,
  asOrganizationJob,
  attemptsOf,
  atTime,
  BODY_OF_EVENT,
  deliveriesOf,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  ENDPOINT_D,
  endpointState,
  enqueuedJobs,
  EVENT_ID,
  fakeFetch,
  middle,
  ORG_A,
  ORG_B,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookEndpoint,
  type DeliveryHarness,
} from "./delivery-world-fixture";
import { queueProbe } from "./queue-probe-fixture";
import { deliverWebhook } from "../services/deliver";

const PAYLOAD = {
  eventId: EVENT_ID,
  type: "uploads.deleted",
  occurredAt: "2026-12-19T10:00:00.000Z",
  data: { uploadId: "up-1" },
};

type FanOutPayload = Parameters<typeof fanOutWebhookEvent>[0];

function fanOut(payload: FanOutPayload = PAYLOAD, organizationId = ORG_A) {
  return asOrganizationJob(organizationId, () =>
    fanOutWebhookEvent(payload, organizationContext({ organizationId })),
  );
}

function eventsOf(organizationId: string) {
  return prisma.webhookEvent.findMany({ where: { organizationId } });
}

async function sendOnlyDelivery() {
  const [delivery] = await deliveriesOf(ORG_A);
  const deliveryId = delivery?.id ?? "";
  const { fetch, calls } = fakeFetch(() => answer(204));
  const outcome = await asOrganizationJob(ORG_A, () =>
    deliverWebhook({ deliveryId, attempt: 1 }, organizationContext(), {
      fetch,
      now: () => new Date(),
      random: middle,
    }),
  );
  return { deliveryId, outcome, calls };
}

export function describeFanOut(harness: DeliveryHarness): void {
  describe(`fanOutWebhookEvent on ${harness.store}`, () => {
    beforeEach(async () => {
      await resetDeliveryWorld(harness);
      atTime("2026-12-19T10:00:02.000Z");
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it("creates one delivery, for the endpoint of the organization that subscribes to the event", async () => {
      await seedWebhookEndpoint();
      await seedWebhookEndpoint({
        id: ENDPOINT_B,
        events: ["api-keys.created"],
      });
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });

      expect(await fanOut()).toEqual({ deliveries: 1 });

      const deliveries = await deliveriesOf(ORG_A);
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0]).toMatchObject({
        endpointId: ENDPOINT_A,
        eventId: EVENT_ID,
        sequence: 0,
        status: "pending",
        attempts: 0,
        nextAttemptAt: new Date("2026-12-19T10:00:02.000Z"),
        createdById: null,
      });
      expect(await deliveriesOf(ORG_B)).toEqual([]);
      expect(await eventsOf(ORG_B)).toEqual([]);
      expect(enqueuedJobs()).toMatchObject([
        {
          organizationId: ORG_A,
          name: "webhooks.deliver",
          payload: { deliveryId: deliveries[0]?.id, attempt: 1 },
          jobKey: `${deliveries[0]?.id}:1`,
          delayMs: 0,
          inTransaction: true,
        },
      ]);
    });

    it("stores the event as it was emitted", async () => {
      await seedWebhookEndpoint();

      await fanOut();

      expect(await eventsOf(ORG_A)).toMatchObject([
        {
          id: EVENT_ID,
          type: "uploads.deleted",
          occurredAt: new Date("2026-12-19T10:00:00.000Z"),
          data: { uploadId: "up-1" },
          dataBytes: null,
        },
      ]);
    });

    it("sends the body of the event", async () => {
      await seedWebhookEndpoint();
      await fanOut();

      const { outcome, calls } = await sendOnlyDelivery();

      expect(outcome).toBe("succeeded");
      expect(calls.map(({ init }) => init.body)).toEqual([BODY_OF_EVENT]);
    });

    it("run twice keeps one event and one delivery, and repeats only the same job key", async () => {
      await seedWebhookEndpoint();

      await fanOut();
      await fanOut();

      expect(await eventsOf(ORG_A)).toHaveLength(1);
      const deliveries = await deliveriesOf(ORG_A);
      expect(deliveries).toHaveLength(1);
      expect([...new Set(enqueuedJobs().map(({ jobKey }) => jobKey))]).toEqual([
        `${deliveries[0]?.id}:1`,
      ]);
    });

    it("run again after a failed enqueue still enqueues the delivery", async () => {
      await seedWebhookEndpoint();
      queueProbe.failure = new Error("queue down");
      await expect(fanOut()).rejects.toThrow("queue down");
      queueProbe.failure = null;

      await fanOut();

      const deliveries = await deliveriesOf(ORG_A);
      expect(deliveries).toHaveLength(1);
      expect(enqueuedJobs()).toMatchObject([
        { payload: { deliveryId: deliveries[0]?.id, attempt: 1 } },
      ]);
    });

    it("gives two subscribed endpoints a delivery each", async () => {
      await seedWebhookEndpoint();
      await seedWebhookEndpoint({ id: ENDPOINT_B });

      expect(await fanOut()).toEqual({ deliveries: 2 });

      expect(
        (await deliveriesOf(ORG_A)).map(({ endpointId }) => endpointId).sort(),
      ).toEqual([ENDPOINT_A, ENDPOINT_B]);
      expect(enqueuedJobs()).toHaveLength(2);
    });

    it("skips an endpoint created one second after the event", async () => {
      await seedWebhookEndpoint();
      await seedWebhookEndpoint({
        id: ENDPOINT_D,
        createdAt: new Date("2026-12-19T10:00:01.000Z"),
      });

      await fanOut();

      expect(
        (await deliveriesOf(ORG_A)).map(({ endpointId }) => endpointId),
      ).toEqual([ENDPOINT_A]);
    });

    it("includes an endpoint created in the millisecond of the event", async () => {
      await seedWebhookEndpoint({
        createdAt: new Date("2026-12-19T10:00:00.000Z"),
      });

      expect(await fanOut()).toEqual({ deliveries: 1 });
    });

    it("skips a disabled endpoint", async () => {
      await seedWebhookEndpoint({ enabled: false, disabledReason: "manual" });

      expect(await fanOut()).toEqual({ deliveries: 0 });

      expect(await deliveriesOf(ORG_A)).toEqual([]);
      expect(enqueuedJobs()).toEqual([]);
    });

    it("stores no event that no endpoint subscribes to", async () => {
      await seedWebhookEndpoint({ events: ["api-keys.created"] });

      expect(await fanOut()).toEqual({ deliveries: 0 });

      expect(await eventsOf(ORG_A)).toEqual([]);
      expect(await deliveriesOf(ORG_A)).toEqual([]);
    });

    it.each([
      [
        "a key the current event no longer declares",
        { uploadId: "up-1", folder: "invoices" },
        `{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"0190a000-0000-7000-8000-00000000a001","data":{"uploadId":"up-1","folder":"invoices"}}`,
      ],
      [
        "without a key the current event declares",
        { folder: "invoices" },
        `{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"0190a000-0000-7000-8000-00000000a001","data":{"folder":"invoices"}}`,
      ],
    ])(
      "delivers data of an older release unchanged: %s",
      async (_label, data, body) => {
        await seedWebhookEndpoint();
        const job = jobs["webhooks.fan-out"];
        const payload = job.payload.parse({ ...PAYLOAD, data });

        await asOrganizationJob(ORG_A, async () =>
          job.run(payload, organizationContext()),
        );
        const { outcome, calls } = await sendOnlyDelivery();

        expect(outcome).toBe("succeeded");
        expect(calls.map(({ init }) => JSON.parse(init.body))).toEqual([
          JSON.parse(body),
        ]);
      },
    );

    it("ends the deliveries of an oversized event as payload-too-large without a call", async () => {
      await seedWebhookEndpoint();

      await fanOut({ ...PAYLOAD, data: null, dataBytes: 60_011 });
      const { deliveryId, outcome, calls } = await sendOnlyDelivery();

      expect(await eventsOf(ORG_A)).toMatchObject([
        { data: null, dataBytes: 60_011 },
      ]);
      expect(outcome).toBe("failed");
      expect(calls).toEqual([]);
      expect(await deliveryRow(deliveryId)).toMatchObject({
        status: "failed",
        lastError: "payload-too-large",
        attempts: 1,
        nextAttemptAt: null,
        claimToken: null,
        claimedUntil: null,
      });
      expect(
        enqueuedJobs().filter(
          ({ payload }) => (payload as { attempt: number }).attempt === 2,
        ),
      ).toEqual([]);
      expect(await endpointState()).toMatchObject({ enabled: true });
      expect(
        (await attemptsOf(deliveryId)).filter(
          ({ statusCode }) => statusCode !== null,
        ),
      ).toEqual([]);
    });

    it("holds an oversized event against no endpoint", async () => {
      await seedWebhookEndpoint({
        consecutiveFailures: 19,
        firstFailureAt: new Date("2026-12-13T10:00:00.000Z"),
        lastSuccessAt: new Date("2026-12-13T09:00:00.000Z"),
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      });

      await fanOut({ ...PAYLOAD, data: null, dataBytes: 60_011 });
      const { outcome } = await sendOnlyDelivery();

      expect(outcome).toBe("failed");
      expect(await endpointState()).toMatchObject({
        enabled: true,
        consecutiveFailures: 19,
        firstFailureAt: new Date("2026-12-13T10:00:00.000Z"),
        lastSuccessAt: new Date("2026-12-13T09:00:00.000Z"),
      });
    });
  });
}
