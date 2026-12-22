import { afterEach, describe, expect, it, vi } from "vitest";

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
import { captureLogs } from "@/test/logs";
import {
  atTime,
  ENDPOINT_A,
  ORG_A,
  resetDeliveryWorld,
  seedWebhookEndpoint,
} from "../../__tests__/delivery-world-fixture";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import {
  describePrune,
  describeRecover,
  loggedBy,
  prune,
} from "../../__tests__/sweep-scenarios-fixture";

describePrune(postgresHarness);
describeRecover(postgresHarness);

describe("webhooks.prune of a log longer than one batch", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("deletes all of 5001 old deliveries", async () => {
    await resetDeliveryWorld(postgresHarness);
    atTime("2027-01-20T00:00:00.000Z");
    await seedWebhookEndpoint();
    await prisma.webhookDelivery.createMany({
      data: Array.from({ length: 5001 }, () => ({
        organizationId: ORG_A,
        endpointId: ENDPOINT_A,
        eventId: null,
        status: "succeeded",
        createdAt: new Date("2026-12-01T10:00:00.000Z"),
      })),
    });
    const logs = captureLogs();

    try {
      await prune();
    } finally {
      logs.restore();
    }

    expect(
      await prisma.webhookDelivery.count({ where: { organizationId: ORG_A } }),
    ).toBe(0);
    expect(loggedBy(logs, "webhook log pruned")).toEqual([
      { level: "info", attributes: { deliveries: 5001, events: 0 } },
    ]);
  });
});
