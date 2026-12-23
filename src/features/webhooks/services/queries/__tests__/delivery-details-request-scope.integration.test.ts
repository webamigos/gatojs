import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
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
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import {
  currentSession,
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

async function seedAttempt(
  organizationId: string,
  overrides: Partial<typeof OWN_ATTEMPT> = {},
): Promise<void> {
  await prisma.webhookAttempt.create({
    data: { ...OWN_ATTEMPT, ...overrides, organizationId, deliveryId },
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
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
  await seedAttempt(world.orgA.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getWebhookDelivery", () => {
  it("returns the delivery of A with its attempts inside the request scope of A", async () => {
    await signInAs(world.alice, world.orgA);

    const details = await runInRequestOrganization(
      { organizationId: world.orgA.id },
      () => getWebhookDelivery(deliveryId),
    );

    expect(details).toMatchObject({
      id: deliveryId,
      status: "delivered",
      attemptLog: [OWN_ATTEMPT],
    });
  });

  it("leaves out an attempt that belongs to B, also outside a request scope", async () => {
    await seedAttempt(world.orgB.id, {
      number: 2,
      responseSnippet: "foreign answer",
    });
    await signInAs(world.alice, world.orgA);

    const details = await getWebhookDelivery(deliveryId);

    expect(details?.attemptLog).toEqual([OWN_ATTEMPT]);
  });

  it("finds nothing for B", async () => {
    await signInAs(world.bob, world.orgB);

    await expect(
      runInRequestOrganization({ organizationId: world.orgB.id }, () =>
        getWebhookDelivery(deliveryId),
      ),
    ).resolves.toBeNull();
  });
});
