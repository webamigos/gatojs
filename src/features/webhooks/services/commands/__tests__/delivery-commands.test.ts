import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import {
  atTime,
  ENDPOINT_A,
  ORG_A,
  resetDeliveryWorld,
  seedPendingDelivery,
} from "../../../__tests__/delivery-world-fixture";
import { signInAs } from "../../../__tests__/webhooks-world-fixture";
import { deleteWebhookEndpoint } from "../endpoint-commands";
import { memoryHarness } from "../../../__tests__/memory-prisma-fixture";
import { describeDeliveryCommands } from "../../../__tests__/delivery-commands-scenarios-fixture";

describeDeliveryCommands(memoryHarness);

describe("deleteWebhookEndpoint of an endpoint with a long log", () => {
  beforeEach(async () => {
    const world = await resetDeliveryWorld(memoryHarness);
    await seedPendingDelivery();
    await signInAs(world.adam, world.orgA);
    atTime("2026-12-19T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function deleteAfter(now: string) {
    return prisma.$transaction(
      async (tx) => {
        await lockForOrganization(tx, ORG_A, `webhooks.endpoint:${ENDPOINT_A}`);
        const deleting = deleteWebhookEndpoint({ id: ENDPOINT_A });
        await new Promise((resolve) => setTimeout(resolve, 100));
        vi.setSystemTime(new Date(now));
        return { deleting };
      },
      { timeout: 300_000 },
    );
  }

  it("may take 60 seconds", async () => {
    const { deleting } = await deleteAfter("2026-12-19T10:01:00.000Z");

    expect(await deleting).toEqual({ success: true });
  });

  it("is rolled back after 60 seconds", async () => {
    const { deleting } = await deleteAfter("2026-12-19T10:01:00.001Z");

    expect(await deleting).toMatchObject({
      success: false,
      code: "webhooks.failed",
    });
    expect(
      await prisma.webhookEndpoint.count({ where: { organizationId: ORG_A } }),
    ).toBe(1);
  });

  function deleteWithSlowStep(slowStep: number, takesMs: number) {
    const begin = prisma.$transaction.bind(prisma) as (
      work: (tx: unknown) => Promise<unknown>,
      options?: object,
    ) => Promise<unknown>;
    let step = 0;
    const slowed = vi.spyOn(prisma, "$transaction").mockImplementation(((
      work: (tx: unknown) => Promise<unknown>,
      options?: object,
    ) =>
      begin(async (tx) => {
        step += 1;
        if (step === slowStep) {
          vi.setSystemTime(new Date(Date.now() + takesMs));
        }
        return work(tx);
      }, options)) as never);
    return deleteWebhookEndpoint({ id: ENDPOINT_A }).finally(() => {
      slowed.mockRestore();
    });
  }

  it.each([
    ["disabling the endpoint", 1],
    ["a batch of the log", 2],
    ["removing the endpoint", 3],
  ])("allows 60 seconds and no more for %s", async (_label, slowStep) => {
    expect(await deleteWithSlowStep(slowStep, 60_001)).toMatchObject({
      success: false,
      code: "webhooks.failed",
    });
    expect(await deleteWithSlowStep(slowStep, 60_000)).toEqual({
      success: true,
    });
  });
});
