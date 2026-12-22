import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry({ env: { TARGET_ENV: "production" } });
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
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import {
  createWebhookEndpoint,
  updateWebhookEndpoint,
} from "../endpoint-commands";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["organizations.member-added"],
};
const INVALID_URL = {
  success: false,
  code: "webhooks.invalid-url",
  error: "Enter an https:// address of a public server.",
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

describe("webhook addresses with TARGET_ENV=production", () => {
  it.each([
    "http://hooks.example.com",
    "https://169.254.169.254/latest",
    "https://hooks.example.com:8080/in",
  ])("create refuses %s", async (url) => {
    await signInAs(world.alice, world.orgA);

    expect(await createWebhookEndpoint({ ...INPUT, url })).toEqual(INVALID_URL);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });

  it.each(["http://hooks.example.com", "https://169.254.169.254/latest"])(
    "update refuses %s",
    async (url) => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);
      await signInAs(world.alice, world.orgA);

      expect(await updateWebhookEndpoint({ id, url })).toEqual(INVALID_URL);
      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expect(deliveredEvents()).toEqual([]);
      expect(webhooksProbe.audits).toEqual([]);
    },
  );

  it("create accepts a public https address", async () => {
    await signInAs(world.alice, world.orgA);

    expect((await createWebhookEndpoint(INPUT)).success).toBe(true);
  });
});
