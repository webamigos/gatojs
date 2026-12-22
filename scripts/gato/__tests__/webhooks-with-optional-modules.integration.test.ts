import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import {
  createWebhookEndpoint,
  rotateWebhookSecret,
  updateWebhookEndpoint,
} from "@/features/webhooks/services/commands/endpoint-commands";
import {
  currentSession,
  seedWorld,
  signInAs,
  type World,
} from "@/features/webhooks/__tests__/webhooks-world-fixture";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["uploads.deleted"],
};

let world: World;

async function auditRows(organizationId: string) {
  return prisma.auditLog.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoints next to audit-logs, uploads and api-keys", () => {
  it("creating an endpoint for uploads.deleted writes one audit log row without the secret", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint(INPUT);

    expect(result.success).toBe(true);
    const rows = await auditRows(world.orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "webhook.endpoint_created",
      entityId: result.data?.id,
      userId: world.alice.id,
      serviceMode: false,
    });
    expect(rows[0]?.newData).toEqual({
      host: "hooks.example.com",
      events: ["uploads.deleted"],
    });
    expect(await auditRows(world.orgB.id)).toEqual([]);
  });

  it("an endpoint takes the events of api-keys", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint({
      ...INPUT,
      events: ["api-keys.created", "api-keys.revoked", "api-keys.deleted"],
    });

    expect(result.success).toBe(true);
  });

  it("a confirmed change in service mode is marked in the audit log", async () => {
    await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

    await createWebhookEndpoint(INPUT, {
      serviceModeConfirmed: true,
      organizationId: world.orgA.id,
    });

    const rows = await auditRows(world.orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.serviceMode).toBe(true);
  });

  it("no audit log row holds a secret after a create, an update and a rotation", async () => {
    await signInAs(world.alice, world.orgA);
    const created = await createWebhookEndpoint(INPUT);
    const id = created.data?.id;

    await updateWebhookEndpoint({ id, description: "ERP 2" });
    const rotated = await rotateWebhookSecret({ id });

    expect(rotated.success).toBe(true);
    const rows = await auditRows(world.orgA.id);
    expect(rows.map(({ action }) => action).sort()).toEqual([
      "webhook.endpoint_created",
      "webhook.endpoint_updated",
      "webhook.secret_rotated",
    ]);
    expect(JSON.stringify(rows)).not.toContain("whsec_");
  });
});
