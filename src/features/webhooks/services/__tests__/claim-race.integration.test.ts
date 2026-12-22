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
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import {
  answer,
  asOrganizationJob,
  asSystemJob,
  attemptsOf,
  atTime,
  DELIVERY,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  enqueuedJobs,
  EVENT_ID,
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
import { claimAttempt } from "../claim-attempt";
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

describe("twenty claims of one organization at the same moment", () => {
  beforeEach(async () => {
    await resetDeliveryWorld(postgresHarness);
    atTime("2026-12-19T10:00:05.000Z");
  });

  it("that all saw a free slot before one of them had the lock end as 5 claimed and 15 deferred", async () => {
    await seedWebhookEndpoint();
    await seedWebhookEvent();
    const deliveries = await prisma.webhookDelivery.createManyAndReturn({
      data: Array.from({ length: 20 }, (_unused, sequence) => ({
        organizationId: ORG_A,
        endpointId: ENDPOINT_A,
        eventId: EVENT_ID,
        sequence,
        status: "pending",
        nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      })),
      select: { id: true },
    });

    const { running } = await prisma.$transaction(
      async (tx) => {
        await lockForOrganization(tx, ORG_A, "webhooks.send");
        const running = Promise.all(
          deliveries.map(({ id }) =>
            asOrganizationJob(ORG_A, () =>
              claimAttempt(
                { deliveryId: id, attempt: 1 },
                organizationContext(),
                {
                  now: () => new Date(),
                  random: () => 0.5,
                  newId: () => `claim-${id}`,
                },
              ),
            ),
          ),
        );
        // WHY: the waiting claims take the whole pool, so nothing here may ask for a connection.
        await new Promise((resolve) => setTimeout(resolve, 700));
        return { running };
      },
      { timeout: 15_000 },
    );
    const outcomes = await running;

    expect(outcomes.filter((outcome) => outcome === "deferred")).toHaveLength(
      15,
    );
    expect(
      outcomes.filter((outcome) => typeof outcome === "object"),
    ).toHaveLength(5);
    expect(
      await prisma.webhookDelivery.count({
        where: { organizationId: ORG_A, claimToken: { not: null } },
      }),
    ).toBe(5);
    expect(enqueuedJobs()).toHaveLength(15);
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
