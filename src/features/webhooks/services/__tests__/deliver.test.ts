import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", async () => {
  const { memoryPrisma } =
    await import("@/features/webhooks/__tests__/memory-prisma-fixture");
  return { prisma: memoryPrisma };
});
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});

import {
  answer,
  asOrganizationJob,
  attemptsOf,
  atTime,
  DELIVERY,
  deliveryRow,
  enqueuedJobs,
  fakeFetch,
  middle,
  ORG_A,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookDelivery,
  seedWebhookEvent,
} from "../../__tests__/delivery-world-fixture";
import { deliverWebhook } from "../deliver";
import { resetMemoryPrisma } from "../../__tests__/memory-prisma-fixture";
import { describeDeliver } from "../../__tests__/deliver-scenarios-fixture";

const harness = {
  store: "memory",
  reset: async () => resetMemoryPrisma(),
};

describeDeliver(harness);

describe("an endpoint deleted between the job's start and its claim", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // WHY: Postgres removes the delivery together with the endpoint, so the state that the second
  // read of the claim sees can be stored only here, where nothing enforces the relation.
  it("ends the job as stale without a call", async () => {
    await resetDeliveryWorld(harness);
    atTime("2026-12-19T10:00:05.000Z");
    await seedWebhookEvent();
    await seedWebhookDelivery();
    const before = await deliveryRow();
    const { fetch, calls } = fakeFetch(() => answer(204));

    const outcome = await asOrganizationJob(ORG_A, () =>
      deliverWebhook(
        { deliveryId: DELIVERY, attempt: 1 },
        organizationContext(),
        { fetch, now: () => new Date(), random: middle },
      ),
    );

    expect(outcome).toBe("stale");
    expect(calls).toEqual([]);
    expect(await deliveryRow()).toEqual(before);
    expect(await attemptsOf()).toEqual([]);
    expect(enqueuedJobs()).toEqual([]);
  });
});
