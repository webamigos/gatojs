import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { prisma } from "@/shared/lib/prisma";
import {
  answer,
  asOrganizationJob,
  asSystemJob,
  attemptsOf,
  atTime,
  DELIVERY,
  deliveryRow,
  ENDPOINT_B,
  enqueuedJobs,
  fakeFetch,
  ORG_A,
  organizationContext,
  resetDeliveryWorld,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  systemContext,
  untilBlocked,
} from "../../__tests__/delivery-world-fixture";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import { deliverWebhook } from "../deliver";
import { recoverStalledDeliveries } from "../recover";

async function whileUncommitted<T>(
  data: { status?: string; claimToken?: string; claimedUntil?: Date },
  run: () => Promise<T>,
): Promise<T> {
  const { running } = await prisma.$transaction(
    async (tx) => {
      await tx.webhookDelivery.updateMany({
        where: { id: DELIVERY, organizationId: ORG_A },
        data,
      });
      const running = run();
      await untilBlocked(postgresHarness, running);
      return { running };
    },
    { timeout: 15_000 },
  );
  return running;
}

function deliverOnce() {
  const { fetch, calls } = fakeFetch(() => answer(204));
  const run = () =>
    asOrganizationJob(ORG_A, () =>
      deliverWebhook(
        { deliveryId: DELIVERY, attempt: 1 },
        organizationContext(),
        { fetch, now: () => new Date(), newId: () => "claim-b" },
      ),
    );
  return { run, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a change that another writer commits after the job read the delivery", () => {
  beforeEach(async () => {
    await resetDeliveryWorld(postgresHarness);
    atTime("2026-12-19T10:00:05.000Z");
  });

  it("wins with its claim over a job that read the delivery as free", async () => {
    await seedPendingDelivery();
    const { run, calls } = deliverOnce();

    const outcome = await whileUncommitted(
      {
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:01:05.000Z"),
      },
      run,
    );

    expect(outcome).toBe("stale");
    expect(calls).toEqual([]);
    expect(await deliveryRow()).toMatchObject({
      status: "pending",
      attempts: 0,
      claimToken: "claim-a",
      claimedUntil: new Date("2026-12-19T10:01:05.000Z"),
    });
    expect(await attemptsOf()).toEqual([]);
    expect(enqueuedJobs()).toEqual([]);
  });

  it.each<[string, () => Promise<void>]>([
    [
      "for a disabled endpoint",
      async () => {
        await seedWebhookEndpoint({ enabled: false });
        await seedWebhookEvent();
        await seedWebhookDelivery();
      },
    ],
    [
      "for an oversized event",
      async () => {
        await seedWebhookEndpoint();
        await seedWebhookEvent({ data: undefined, dataBytes: 60_011 });
        await seedWebhookDelivery();
      },
    ],
    [
      "while five other sends are running",
      async () => {
        await seedPendingDelivery();
        await seedWebhookEndpoint({ id: ENDPOINT_B });
        await prisma.webhookDelivery.createMany({
          data: Array.from({ length: 5 }, () => ({
            organizationId: ORG_A,
            endpointId: ENDPOINT_B,
            eventId: null,
            status: "pending",
            claimToken: "claim-of-another-job",
            claimedUntil: new Date("2026-12-19T10:00:30.000Z"),
          })),
        });
      },
    ],
  ])("keeps its cancel %s", async (_label, seed) => {
    await seed();
    const { run, calls } = deliverOnce();

    expect(await whileUncommitted({ status: "canceled" }, run)).toBe("stale");

    expect(calls).toEqual([]);
    expect(await deliveryRow()).toMatchObject({
      status: "canceled",
      attempts: 0,
      nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      lastError: null,
    });
    expect(await attemptsOf()).toEqual([]);
    expect(enqueuedJobs()).toEqual([]);
  });
});

describe("a claim that is committed after the recovery listed the delivery", () => {
  it("keeps the delivery from being requeued", async () => {
    await resetDeliveryWorld(postgresHarness);
    atTime("2026-12-19T10:11:00.000Z");
    await seedPendingDelivery();

    const result = await whileUncommitted(
      {
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:12:00.000Z"),
      },
      () =>
        asSystemJob(() =>
          recoverStalledDeliveries({ stalledForMs: 600_000 }, systemContext()),
        ),
    );

    expect(result).toEqual({ requeued: 0 });
    expect(enqueuedJobs()).toEqual([]);
    expect(await deliveryRow()).toMatchObject({
      claimToken: "claim-a",
      nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
    });
  });
});
