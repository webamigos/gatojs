import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  countEndpoints,
  currentSession,
  endpointRow,
  seedEndpoint,
  seedEndpoints,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import {
  getWebhookEndpoint,
  listWebhookEndpoints,
} from "../../queries/endpoint-queries";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../endpoint-commands";

const NOT_FOUND = {
  success: false,
  code: "webhooks.endpoint-not-found",
  error: "Endpoint not found.",
};

let world: World;

beforeEach(async () => {
  await resetDatabase();
  webhooksProbe.reset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoint commands of another organization", () => {
  it.each([
    [
      "update",
      (id: string) =>
        updateWebhookEndpoint({
          id,
          url: "https://taken.example.com/in",
          description: "Taken over",
          events: ["users.invited"],
        }),
    ],
    [
      "disable",
      (id: string) => setWebhookEndpointEnabled({ id, enabled: false }),
    ],
    ["rotate", (id: string) => rotateWebhookSecret({ id })],
    ["delete", (id: string) => deleteWebhookEndpoint({ id })],
  ])("%s finds no endpoint and leaves the row", async (_name, command) => {
    const { id } = await seedEndpoint(world.orgA.id);
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.bob, world.orgB);

    expect(await command(id)).toEqual(NOT_FOUND);

    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });

  it("enabling finds no endpoint and leaves it disabled", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      enabled: false,
      disabledReason: "failures",
      consecutiveFailures: 25,
    });
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.bob, world.orgB);

    expect(await setWebhookEndpointEnabled({ id, enabled: true })).toEqual(
      NOT_FOUND,
    );
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
  });

  it("create counts only the endpoints of its own organization", async () => {
    await seedEndpoints(world.orgA.id, 10);
    await signInAs(world.bob, world.orgB);

    const result = await createWebhookEndpoint({
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["organizations.member-added"],
      organizationId: world.orgA.id,
    });

    expect(result.success).toBe(true);
    expect(await countEndpoints(world.orgA.id)).toBe(10);
    expect(await countEndpoints(world.orgB.id)).toBe(1);
  });

  it("a rotation of one endpoint leaves the other endpoints of the organization", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    const { id: siblingId } = await seedEndpoint(world.orgA.id);
    const { id: foreignId } = await seedEndpoint(world.orgB.id);
    const sibling = await endpointRow(siblingId, world.orgA.id);
    const foreign = await endpointRow(foreignId, world.orgB.id);
    await signInAs(world.alice, world.orgA);

    expect((await rotateWebhookSecret({ id })).success).toBe(true);

    expect(await endpointRow(siblingId, world.orgA.id)).toEqual(sibling);
    expect(await endpointRow(foreignId, world.orgB.id)).toEqual(foreign);
  });
});

describe("webhook endpoint queries", () => {
  const CREATED_AT = new Date("2026-12-19T09:00:00.000Z");
  const LAST_SUCCESS_AT = new Date("2026-12-19T10:00:00.000Z");

  async function seedNamed(organizationId: string, description: string) {
    return seedEndpoint(organizationId, {
      description,
      createdAt: CREATED_AT,
      lastSuccessAt: LAST_SUCCESS_AT,
      enabled: false,
      disabledReason: "gone",
    });
  }

  it("list returns the endpoints of the active organization without ciphertext", async () => {
    const { id } = await seedNamed(world.orgA.id, "Endpoint A");
    await seedNamed(world.orgB.id, "Endpoint B");
    await signInAs(world.alice, world.orgA);

    expect(await listWebhookEndpoints()).toEqual([
      {
        id,
        url: "https://seeded.example.com/in",
        description: "Endpoint A",
        events: ["organizations.member-added"],
        enabled: false,
        disabledReason: "gone",
        lastSuccessAt: LAST_SUCCESS_AT,
        createdAt: CREATED_AT,
      },
    ]);
  });

  it("list returns the newest endpoint first", async () => {
    await seedEndpoint(world.orgA.id, {
      description: "Middle",
      createdAt: new Date("2026-12-18T09:00:00.000Z"),
    });
    await seedEndpoint(world.orgA.id, {
      description: "Newest",
      createdAt: new Date("2026-12-19T09:00:00.000Z"),
    });
    await seedEndpoint(world.orgA.id, {
      description: "Oldest",
      createdAt: new Date("2026-12-17T09:00:00.000Z"),
    });
    await signInAs(world.alice, world.orgA);

    const endpoints = await listWebhookEndpoints();

    expect(endpoints.map(({ description }) => description)).toEqual([
      "Newest",
      "Middle",
      "Oldest",
    ]);
  });

  it("get returns one endpoint of the active organization without ciphertext", async () => {
    const { id } = await seedNamed(world.orgA.id, "Endpoint A");
    await signInAs(world.adam, world.orgA);

    expect(await getWebhookEndpoint(id)).toEqual({
      id,
      url: "https://seeded.example.com/in",
      description: "Endpoint A",
      events: ["organizations.member-added"],
      enabled: false,
      disabledReason: "gone",
      lastSuccessAt: LAST_SUCCESS_AT,
      createdAt: CREATED_AT,
    });
  });

  it("show nothing of another organization", async () => {
    const { id } = await seedNamed(world.orgA.id, "Endpoint A");
    await signInAs(world.bob, world.orgB);

    expect(await listWebhookEndpoints()).toEqual([]);
    expect(await getWebhookEndpoint(id)).toBeNull();
  });

  it.each(["e-1", "00000000-0000-4000-8000-000000000000"])(
    "get returns null for the id %s",
    async (id) => {
      await signInAs(world.alice, world.orgA);

      expect(await getWebhookEndpoint(id)).toBeNull();
    },
  );

  it("are not found for a member", async () => {
    const { id } = await seedNamed(world.orgA.id, "Endpoint A");
    await signInAs(world.carol, world.orgA);

    await expect(listWebhookEndpoints()).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(getWebhookEndpoint(id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("need a session", async () => {
    const { id } = await seedNamed(world.orgA.id, "Endpoint A");

    await expect(listWebhookEndpoints()).rejects.toThrow("NEXT_REDIRECT");
    await expect(getWebhookEndpoint(id)).rejects.toThrow("NEXT_REDIRECT");
  });
});
