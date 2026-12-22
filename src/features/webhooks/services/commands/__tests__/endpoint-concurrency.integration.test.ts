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

import { auth } from "@/shared/lib/auth";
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
import { openSecrets } from "../../endpoint-secret";
import {
  createWebhookEndpoint,
  rotateWebhookSecret,
} from "../endpoint-commands";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["organizations.member-added"],
};

let world: World;

beforeEach(async () => {
  // WHY: with vi.mock, commands started together can load the real auth instead of the mock.
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => currentSession.value) as never,
  );
  await resetDatabase();
  webhooksProbe.reset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoint commands started together", () => {
  it("ten creates on an organization with 5 endpoints end with exactly 10", async () => {
    await seedEndpoints(world.orgA.id, 5);
    await signInAs(world.alice, world.orgA);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => createWebhookEndpoint(INPUT)),
    );

    expect(await countEndpoints(world.orgA.id)).toBe(10);
    expect(results.filter(({ success }) => success)).toHaveLength(5);
    expect(
      results.filter(({ code }) => code === "webhooks.limit-reached"),
    ).toHaveLength(5);
    expect(deliveredEvents()).toHaveLength(5);
    expect(webhooksProbe.audits).toHaveLength(5);
  });

  it.each([1, 2, 3, 4, 5])(
    "two rotations store and return exactly one secret (round %i)",
    async () => {
      await signInAs(world.alice, world.orgA);
      const created = await createWebhookEndpoint(INPUT);
      const id = created.data?.id ?? "";
      webhooksProbe.reset();

      const results = await Promise.all([
        rotateWebhookSecret({ id }),
        rotateWebhookSecret({ id }),
      ]);

      const succeeded = results.filter(({ success }) => success);
      const refused = results.filter(({ success }) => !success);
      expect(succeeded).toHaveLength(1);
      expect(refused).toEqual([
        {
          success: false,
          code: "webhooks.rotation-pending",
          error:
            "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
        },
      ]);
      expect(
        await openSecrets(await endpointRow(id, world.orgA.id), new Date()),
      ).toEqual([succeeded[0]?.data?.secret, created.data?.secret]);
      expect(deliveredEvents()).toEqual([
        { name: "webhooks.secret-rotated", payload: { endpointId: id } },
      ]);
      expect(webhooksProbe.audits).toHaveLength(1);
    },
  );

  it("rotations of two endpoints do not refuse each other", async () => {
    const { id: firstId } = await seedEndpoint(world.orgA.id);
    const { id: secondId } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    const results = await Promise.all([
      rotateWebhookSecret({ id: firstId }),
      rotateWebhookSecret({ id: secondId }),
    ]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
  });
});
