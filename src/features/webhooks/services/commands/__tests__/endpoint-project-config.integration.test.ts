import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

const { projectConfig } = vi.hoisted(() => ({
  projectConfig: {
    modules: {
      webhooks: { permissions: { "webhooks.manage": ["owner", "member"] } },
    },
    security: { outbound: { allowedHosts: ["*.partner.example"] } },
  } as GatoConfig,
}));

vi.mock("@/gato.config", () => ({
  default: {
    ...projectConfig,
    security: { ...projectConfig.security, requestTenantGuard: "error" },
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry({ gatoConfig: projectConfig });
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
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
  deliveriesOf,
  DELIVERY,
  ENDPOINT_A,
  ORG_A,
  seedDeliveryWorld,
  seedPendingDelivery,
} from "../../../__tests__/delivery-world-fixture";
import { queueProbe } from "../../../__tests__/queue-probe-fixture";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  countEndpoints,
  currentSession,
  endpointRow,
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import {
  getWebhookEndpoint,
  listWebhookEndpoints,
} from "../../queries/endpoint-queries";
import { resendWebhookDelivery, sendWebhookTest } from "../delivery-commands";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../endpoint-commands";

const ALLOWED = {
  url: "https://erp.partner.example/in",
  description: "ERP",
  events: ["organizations.member-added"],
};
const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const HOST_NOT_ALLOWED = {
  success: false,
  code: "webhooks.host-not-allowed",
  error: "This address is not allowed in this app.",
};

let world: World;

beforeEach(async () => {
  await resetDatabase();
  webhooksProbe.reset();
  queueProbe.reset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhooks.manage taken from admins in the project config", () => {
  it.each([
    [
      "update",
      (id: string) => updateWebhookEndpoint({ id, description: "ERP 2" }),
    ],
    [
      "disable",
      (id: string) => setWebhookEndpointEnabled({ id, enabled: false }),
    ],
    ["rotate", (id: string) => rotateWebhookSecret({ id })],
    ["delete", (id: string) => deleteWebhookEndpoint({ id })],
  ])(
    "denies %s to an admin and, by module role, to a member",
    async (_name, command) => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);

      await signInAs(world.adam, world.orgA);
      expect(await command(id)).toEqual(DENIED);
      await signInAs(world.carol, world.orgA);
      expect(await command(id)).toEqual(DENIED);

      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expect(deliveredEvents()).toEqual([]);
      expect(webhooksProbe.audits).toEqual([]);
    },
  );

  it("denies create to an admin and, by module role, to a member", async () => {
    await signInAs(world.adam, world.orgA);
    expect(await createWebhookEndpoint(ALLOWED)).toEqual(DENIED);
    await signInAs(world.carol, world.orgA);
    expect(await createWebhookEndpoint(ALLOWED)).toEqual(DENIED);

    expect(await countEndpoints(world.orgA.id)).toBe(0);
  });

  it.each([
    ["an admin", "adam"],
    ["a member, by module role,", "carol"],
  ] as const)("hides the endpoints from %s", async (_label, person) => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world[person], world.orgA);

    await expect(listWebhookEndpoints()).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(getWebhookEndpoint(id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("keeps the endpoints readable for an owner", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(await listWebhookEndpoints()).toEqual([
      expect.objectContaining({ id, url: "https://seeded.example.com/in" }),
    ]);
    expect(await getWebhookEndpoint(id)).toMatchObject({
      id,
      url: "https://seeded.example.com/in",
    });
  });

  it("keeps create open to an owner", async () => {
    await signInAs(world.alice, world.orgA);

    expect((await createWebhookEndpoint(ALLOWED)).success).toBe(true);
  });
});

describe.each([
  ["resend", () => resendWebhookDelivery({ deliveryId: DELIVERY })],
  ["test", () => sendWebhookTest({ id: ENDPOINT_A })],
])("webhooks.manage taken from admins: %s", (_name, command) => {
  beforeEach(async () => {
    await resetDatabase();
    world = await seedDeliveryWorld();
    await seedPendingDelivery();
  });

  it.each([
    ["an admin", "adam"],
    ["a member, by module role,", "carol"],
  ] as const)("is denied to %s", async (_label, person) => {
    await signInAs(world[person], world.orgA);

    expect(await command()).toEqual(DENIED);

    expect((await deliveriesOf(ORG_A)).map(({ id }) => id)).toEqual([DELIVERY]);
    expect(queueProbe.enqueued).toEqual([]);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });

  it("is open to an owner", async () => {
    await signInAs(world.alice, world.orgA);

    expect(await command()).toMatchObject({ success: true });

    expect(await deliveriesOf(ORG_A)).toHaveLength(2);
  });
});

describe("security.outbound.allowedHosts in the project config", () => {
  it("refuses a new endpoint on another host", async () => {
    await signInAs(world.alice, world.orgA);

    expect(
      await createWebhookEndpoint({
        ...ALLOWED,
        url: "https://hooks.example.com",
      }),
    ).toEqual(HOST_NOT_ALLOWED);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expect(deliveredEvents()).toEqual([]);
  });

  it("refuses moving an endpoint to another host", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(
      await updateWebhookEndpoint({ id, url: "https://hooks.example.com" }),
    ).toEqual(HOST_NOT_ALLOWED);
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expect(deliveredEvents()).toEqual([]);
  });
});
