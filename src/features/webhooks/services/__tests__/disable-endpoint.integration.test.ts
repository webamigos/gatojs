import { beforeEach, describe, expect, it, vi } from "vitest";

const { mailQueue } = vi.hoisted(() => ({
  mailQueue: { isBroken: false, failedStatements: 0 },
}));

vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  const enqueueJob: typeof recordEnqueue = async (
    origin,
    name,
    payload,
    options,
  ) => {
    if (!mailQueue.isBroken) {
      return recordEnqueue(origin, name, payload, options);
    }
    if (name === "jobs.send-mail") {
      mailQueue.failedStatements += 1;
      await (options?.tx as Prisma.TransactionClient).member.create({
        data: {
          organizationId: ORG_A,
          userId: "0190a000-0000-7000-8000-0000000000ff",
          role: "member",
        },
      });
    }
    // WHY: a query on the aborted transaction here would throw 25P02 too, and hide a disable that
    // does not notice the failure itself.
    return { outboxId: "outbox-unused", duplicate: false };
  };
  return { enqueueJob };
});
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import type { Prisma } from "@/generated/prisma/client";
import {
  endpointState,
  ORG_A,
  resetDeliveryWorld,
  seedWebhookEndpoint,
} from "../../__tests__/delivery-world-fixture";
import { disableAutomatically } from "../../__tests__/disable-endpoint-fixture";
import { describeEndpointHealth } from "../../__tests__/health-scenarios-fixture";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import { webhooksProbe } from "../../__tests__/webhooks-registry-fixture";

describe("an automatic disable whose mail queue fails in the database", () => {
  beforeEach(async () => {
    await resetDeliveryWorld(postgresHarness);
    await seedWebhookEndpoint();
    mailQueue.isBroken = true;
    mailQueue.failedStatements = 0;
    return () => {
      mailQueue.isBroken = false;
    };
  });

  it("is rejected and leaves the endpoint enabled, with no audit", async () => {
    await expect(disableAutomatically("gone")).rejects.toThrow("25P02");

    expect(mailQueue.failedStatements).toBe(2);
    expect(await endpointState()).toMatchObject({
      enabled: true,
      disabledReason: null,
      disabledAt: null,
    });
    expect(webhooksProbe.audits).toEqual([]);
  });
});

describeEndpointHealth(postgresHarness);
