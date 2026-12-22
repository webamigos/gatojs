import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});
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

import { newId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import {
  answer,
  asOrganizationJob,
  ENDPOINT_A,
  middle,
  ORG_A,
  organizationContext,
  resetDeliveryWorld,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  stalledFetch,
} from "../../../__tests__/delivery-world-fixture";
import { signInAs } from "../../../__tests__/webhooks-world-fixture";
import { deliverWebhook } from "../../deliver";
import { deleteWebhookEndpoint } from "../endpoint-commands";

const HARNESS = { store: "Postgres", reset: resetDatabase };

function endpointsLeft(): Promise<number> {
  return prisma.webhookEndpoint.count({ where: { organizationId: ORG_A } });
}

describe("deleteWebhookEndpoint on Postgres", () => {
  beforeEach(async () => {
    const world = await resetDeliveryWorld(HARNESS);
    await signInAs(world.adam, world.orgA);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("never deadlocks with results that are saved at the same time, 20 times", async () => {
    for (let round = 0; round < 20; round += 1) {
      const endpointId = newId();
      await seedWebhookEndpoint({ id: endpointId });
      const sends = [];
      for (let index = 0; index < 5; index += 1) {
        const deliveryId = newId();
        await seedWebhookDelivery({
          id: deliveryId,
          endpointId,
          eventId: null,
        });
        const { fetch, hasStarted, respond } = stalledFetch();
        const saved = asOrganizationJob(ORG_A, () =>
          deliverWebhook({ deliveryId, attempt: 1 }, organizationContext(), {
            fetch,
            random: middle,
          }),
        );
        await hasStarted;
        sends.push({ saved, respond });
      }

      sends.forEach(({ respond }) => respond(answer(500)));
      const [deleted, ...outcomes] = await Promise.allSettled([
        new Promise((resolve) => setTimeout(resolve, round)).then(() =>
          deleteWebhookEndpoint({ id: endpointId }),
        ),
        ...sends.map(({ saved }) => saved),
      ]);

      expect(deleted, `round ${round}`).toEqual({
        status: "fulfilled",
        value: { success: true },
      });
      expect(
        outcomes.filter(({ status }) => status === "rejected"),
        `round ${round}`,
      ).toEqual([]);
      expect(await endpointsLeft(), `round ${round}`).toBe(0);
    }
  }, 60_000);

  it("holds no row while it waits for the lock, and waits longer than 5 seconds", async () => {
    await seedPendingDelivery();

    const { deleting } = await prisma.$transaction(
      async (tx) => {
        await lockForOrganization(tx, ORG_A, `webhooks.endpoint:${ENDPOINT_A}`);
        const deleting = deleteWebhookEndpoint({ id: ENDPOINT_A });
        await new Promise((resolve) => setTimeout(resolve, 6_000));
        const free = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM webhook_endpoints
          WHERE organization_id = ${ORG_A}::uuid FOR UPDATE SKIP LOCKED`;
        expect(free).toEqual([{ id: ENDPOINT_A }]);
        return { deleting };
      },
      { timeout: 15_000 },
    );

    expect(await deleting).toEqual({ success: true });
    expect(await endpointsLeft()).toBe(0);
  });
});
