import { beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { prisma } from "@/shared/lib/prisma";
import { memoryHarness } from "../../../__tests__/memory-prisma-fixture";
import {
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import { getWebhookDelivery } from "../delivery-queries";

const OWN_ATTEMPT = {
  number: 1,
  startedAt: new Date("2026-12-22T10:00:00.000Z"),
  durationMs: 120,
  statusCode: 200,
  error: null,
  responseSnippet: "own answer",
};

let world: World;
let deliveryId: string;

beforeEach(async () => {
  await memoryHarness.reset();
  world = await seedWorld();
  const endpoint = await seedEndpoint(world.orgA.id);
  const delivery = await prisma.webhookDelivery.create({
    data: {
      organizationId: world.orgA.id,
      endpointId: endpoint.id,
      status: "delivered",
      attempts: 1,
      lastStatusCode: 200,
    },
    select: { id: true },
  });
  deliveryId = delivery.id;
  await prisma.webhookAttempt.create({
    data: { ...OWN_ATTEMPT, organizationId: world.orgA.id, deliveryId },
  });
});

describe("getWebhookDelivery", () => {
  it("leaves out an attempt that is stored under another organization", async () => {
    await prisma.webhookAttempt.create({
      data: {
        ...OWN_ATTEMPT,
        number: 2,
        responseSnippet: "foreign answer",
        organizationId: world.orgB.id,
        deliveryId,
      },
    });
    await signInAs(world.alice, world.orgA);

    const details = await getWebhookDelivery(deliveryId);

    expect(details?.attemptLog).toEqual([OWN_ATTEMPT]);
  });

  it("finds nothing for the owner of another organization", async () => {
    await signInAs(world.bob, world.orgB);

    await expect(getWebhookDelivery(deliveryId)).resolves.toBeNull();
  });
});
