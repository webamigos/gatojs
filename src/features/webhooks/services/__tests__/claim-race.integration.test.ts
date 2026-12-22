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
import { resetDatabase } from "@/test/integration/database";
import {
  answer,
  asOrganizationJob,
  attemptsOf,
  atTime,
  DELIVERY,
  deliveryRow,
  enqueuedJobs,
  fakeFetch,
  ORG_A,
  organizationContext,
  resetDeliveryWorld,
  seedPendingDelivery,
} from "../../__tests__/delivery-world-fixture";
import { deliverWebhook } from "../deliver";

const HARNESS = { store: "Postgres", reset: resetDatabase };

describe("a claim that another writer commits first", () => {
  beforeEach(async () => {
    await resetDeliveryWorld(HARNESS);
    atTime("2026-12-19T10:00:05.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("wins over a job that read the delivery as free before the commit", async () => {
    await seedPendingDelivery();
    const { fetch, calls } = fakeFetch(() => answer(204));

    const late = await prisma.$transaction(async (tx) => {
      await tx.webhookDelivery.updateMany({
        where: { id: DELIVERY, organizationId: ORG_A },
        data: {
          claimToken: "claim-a",
          claimedUntil: new Date("2026-12-19T10:01:05.000Z"),
        },
      });
      const outcome = asOrganizationJob(ORG_A, () =>
        deliverWebhook(
          { deliveryId: DELIVERY, attempt: 1 },
          organizationContext(),
          { fetch, now: () => new Date(), newId: () => "claim-b" },
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { outcome };
    });

    expect(await late.outcome).toBe("stale");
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
});
