import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
});
vi.mock("@/features/webhooks/components/endpoint-detail", () => ({
  EndpointDetail: () => null,
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  setRequestLocale: vi.fn(),
}));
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

import {
  currentSession,
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "@/features/webhooks/__tests__/webhooks-world-fixture";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import WebhookEndpointPage from "../page";

let world: World;
let endpointOfA: string;
let newerOfA: string;
let olderOfA: string;
let deliveryOfB: string;

async function seedDelivery(
  organizationId: string,
  endpointId: string,
  createdAt: string,
): Promise<string> {
  const { id } = await prisma.webhookDelivery.create({
    data: {
      organizationId,
      endpointId,
      status: "delivered",
      attempts: 1,
      lastStatusCode: 200,
      createdAt: new Date(createdAt),
    },
    select: { id: true },
  });
  return id;
}

async function actionsOfEndpointA() {
  await signInAs(world.alice, world.orgA);
  const { props } = await WebhookEndpointPage({
    params: Promise.resolve({ locale: "en", id: endpointOfA }),
  });
  seenQueries.length = 0;
  return props as {
    loadOlder: (cursor: unknown) => Promise<unknown>;
    loadDelivery: (deliveryId: unknown) => Promise<unknown>;
  };
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  world = await seedWorld();
  endpointOfA = (await seedEndpoint(world.orgA.id)).id;
  const endpointOfB = (await seedEndpoint(world.orgB.id)).id;
  olderOfA = await seedDelivery(
    world.orgA.id,
    endpointOfA,
    "2026-12-19T10:00:00.000Z",
  );
  newerOfA = await seedDelivery(
    world.orgA.id,
    endpointOfA,
    "2026-12-19T11:00:00.000Z",
  );
  deliveryOfB = await seedDelivery(
    world.orgB.id,
    endpointOfB,
    "2026-12-19T12:00:00.000Z",
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("loadOlder of /webhooks/<id>", () => {
  it("reads the older deliveries in the scope of A", async () => {
    const { loadOlder } = await actionsOfEndpointA();

    await expect(loadOlder(newerOfA)).resolves.toMatchObject({
      items: [{ id: olderOfA }],
      nextCursor: null,
    });
    expect(scopesOf("WebhookDelivery.findFirst")).toEqual([world.orgA.id]);
    expect(scopesOf("WebhookDelivery.findMany")).toEqual([world.orgA.id]);
  });

  it("gives nothing for a delivery of B", async () => {
    const { loadOlder } = await actionsOfEndpointA();

    await expect(loadOlder(deliveryOfB)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it("runs in the scope of B after the user switched to B, and finds nothing of A", async () => {
    const { loadOlder } = await actionsOfEndpointA();
    await signInAs(world.bob, world.orgB);

    await expect(loadOlder(newerOfA)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(scopesOf("WebhookDelivery.findFirst")).toEqual([world.orgB.id]);
  });
});

describe("loadDelivery of /webhooks/<id>", () => {
  it("reads a delivery in the scope of A", async () => {
    const { loadDelivery } = await actionsOfEndpointA();

    await expect(loadDelivery(newerOfA)).resolves.toMatchObject({
      id: newerOfA,
    });
    expect(scopesOf("WebhookDelivery.findFirst")).toEqual([world.orgA.id]);
  });

  it("gives nothing for a delivery of B", async () => {
    const { loadDelivery } = await actionsOfEndpointA();

    await expect(loadDelivery(deliveryOfB)).resolves.toBeNull();
  });

  it("refuses a member and reads no delivery", async () => {
    const { loadDelivery } = await actionsOfEndpointA();
    await signInAs(world.carol, world.orgA);

    await expect(loadDelivery(newerOfA)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(scopesOf("WebhookDelivery.findFirst")).toEqual([]);
  });

  it("sends a visitor without a session away and reads no delivery", async () => {
    const { loadDelivery } = await actionsOfEndpointA();
    currentSession.value = null;

    await expect(loadDelivery(newerOfA)).rejects.toThrow("NEXT_REDIRECT");
    expect(scopesOf("WebhookDelivery.findFirst")).toEqual([]);
  });
});
