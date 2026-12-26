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

import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import {
  HELD_TRANSACTION_MS,
  openGates,
  watched,
  type Gates,
} from "../../__tests__/delete-gates-fixture";
import {
  deliveriesOf,
  DELIVERY,
  ENDPOINT_A,
  ENDPOINT_C,
  enqueuedJobs,
  EVENT_ID,
  ORG_A,
  ORG_B,
  OTHER_DELIVERY,
  resetDeliveryWorld,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
} from "../../__tests__/delivery-world-fixture";
import { holdNextQuery } from "../../__tests__/held-query-fixture";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import { prune } from "../../__tests__/sweep-scenarios-fixture";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../__tests__/webhooks-registry-fixture";
import { signInAs, type World } from "../../__tests__/webhooks-world-fixture";
import {
  resendWebhookDelivery,
  sendWebhookTest,
} from "../commands/delivery-commands";

const FOREIGN_EVENT = "0190a000-0000-7000-8000-000000000002";
const PAST_RETENTION = new Date("2026-01-10T10:00:00.000Z");
const DELIVERY_NOT_FOUND = {
  success: false,
  code: "webhooks.delivery-not-found",
  error: "Delivery not found.",
};
const RESEND_LOCK = { text: /pg_advisory_xact_lock/, value: "webhooks.resend" };
const DELIVERY_INSERT = { text: /INSERT INTO\s+\S*webhook_deliveries/i };

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

let world: World;
let gates: Gates;

async function eventsOf(organizationId: string): Promise<string[]> {
  const events = await prisma.webhookEvent.findMany({
    where: { organizationId },
    select: { id: true },
  });
  return events.map(({ id }) => id);
}

async function seedOldLog(): Promise<void> {
  await seedWebhookEndpoint();
  await seedWebhookEvent({ createdAt: PAST_RETENTION });
  await seedWebhookDelivery({
    status: "succeeded",
    nextAttemptAt: null,
    createdAt: PAST_RETENTION,
  });
}

async function seedRecentForeignLog(): Promise<void> {
  await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
  await seedWebhookEvent({
    id: FOREIGN_EVENT,
    organizationId: ORG_B,
    createdAt: new Date(),
  });
  await seedWebhookDelivery({
    id: OTHER_DELIVERY,
    organizationId: ORG_B,
    endpointId: ENDPOINT_C,
    eventId: FOREIGN_EVENT,
    status: "succeeded",
    createdAt: new Date(),
  });
}

function inTransaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return prisma.$transaction(work, { timeout: HELD_TRANSACTION_MS });
}

function keepEventFromBeingDeleted(tx: Transaction): Promise<unknown> {
  return tx.$queryRaw`
    SELECT id FROM webhook_events WHERE id = ${EVENT_ID}::uuid FOR KEY SHARE`;
}

describe("webhooks.prune next to a resend of an old event", () => {
  beforeEach(async () => {
    world = await resetDeliveryWorld(postgresHarness);
    await seedOldLog();
    await signInAs(world.adam, world.orgA);
    gates = await openGates();
  });

  afterEach(async () => {
    await gates.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("deletes no event of the organization while a resend holds its lock", async () => {
    const { pruning, during } = await inTransaction(async (tx) => {
      await lockForOrganization(tx, ORG_A, "webhooks.resend");
      const pruning = watched(prune());
      await gates.untilAllWait([pruning]);
      const during = {
        hasEnded: pruning.settled(),
        events: await eventsOf(ORG_A),
      };
      return { pruning, during };
    });

    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    expect(during).toEqual({ hasEnded: false, events: [EVENT_ID] });
    expect(await eventsOf(ORG_A)).toEqual([]);
  });

  it("deletes the old event after a resend that holds the lock for 6 seconds", async () => {
    const pruning = await inTransaction(async (tx) => {
      await lockForOrganization(tx, ORG_A, "webhooks.resend");
      const pruning = watched(prune());
      await gates.untilAllWait([pruning]);
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      return { result: pruning.result };
    });

    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    expect(await eventsOf(ORG_A)).toEqual([]);
  });

  it("does not wait for a resend of an organization that has nothing to delete", async () => {
    await seedRecentForeignLog();

    const { pruning, during } = await inTransaction(async (tx) => {
      await lockForOrganization(tx, ORG_B, "webhooks.resend");
      const pruning = watched(prune());
      await gates.untilAllWait([pruning]);
      const during = {
        hasEnded: pruning.settled(),
        events: await eventsOf(ORG_A),
      };
      return { pruning, during };
    });

    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    expect(during).toEqual({ hasEnded: true, events: [] });
    expect(await eventsOf(ORG_B)).toEqual([FOREIGN_EVENT]);
  });

  it("holds the lock of the organization during the delete, and of no other organization", async () => {
    await seedRecentForeignLog();

    const { works, during } = await inTransaction(async (tx) => {
      await keepEventFromBeingDeleted(tx);
      const pruning = watched(prune());
      await gates.untilAllWait([pruning]);
      const own = watched(sendWebhookTest({ id: ENDPOINT_A }));
      await gates.untilAllWait([pruning, own]);
      await signInAs(world.bob, world.orgB);
      const foreign = watched(
        resendWebhookDelivery({ deliveryId: OTHER_DELIVERY }),
      );
      await gates.untilAllWait([pruning, own, foreign]);
      const during = {
        pruneEnded: pruning.settled(),
        ownEnded: own.settled(),
        foreignEnded: foreign.settled(),
      };
      return { works: { pruning, own, foreign }, during };
    });

    expect(await works.pruning.result).toMatchObject({ status: "fulfilled" });
    expect(await works.own.result).toMatchObject({ value: { success: true } });
    expect(await works.foreign.result).toMatchObject({
      value: { success: true },
    });
    expect(during).toEqual({
      pruneEnded: false,
      ownEnded: false,
      foreignEnded: true,
    });
  });

  it("keeps the event and the new delivery of a resend that commits first", async () => {
    const insert = holdNextQuery("after", DELIVERY_INSERT);
    const resending = resendWebhookDelivery({ deliveryId: DELIVERY });
    await insert.untilHeld(resending);
    const pruning = watched(prune());
    await gates.untilAllWait([pruning]);
    insert.release();

    const result = await resending;

    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    expect(result).toEqual({
      success: true,
      data: { deliveryId: expect.any(String) },
    });
    expect(await eventsOf(ORG_A)).toEqual([EVENT_ID]);
    expect(await deliveriesOf(ORG_A)).toMatchObject([
      {
        id: result.data?.deliveryId,
        eventId: EVENT_ID,
        sequence: 1,
        status: "pending",
      },
    ]);
  });

  async function expectNothingResent(result: unknown): Promise<void> {
    expect(result).toEqual(DELIVERY_NOT_FOUND);
    expect(await eventsOf(ORG_A)).toEqual([]);
    expect(await deliveriesOf(ORG_A)).toEqual([]);
    expect(enqueuedJobs()).toEqual([]);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  }

  it("lets a resend find no delivery when it ends just before the resend takes the lock", async () => {
    const lock = holdNextQuery("before", RESEND_LOCK);
    const resending = resendWebhookDelivery({ deliveryId: DELIVERY });
    await lock.untilHeld(resending);
    await prune();
    lock.release();

    await expectNothingResent(await resending);
  });

  it("lets a resend find no delivery when the resend takes the lock during the delete", async () => {
    const lock = holdNextQuery("before", RESEND_LOCK);
    const resending = watched(resendWebhookDelivery({ deliveryId: DELIVERY }));
    await lock.untilHeld(resending.result);

    const { pruning } = await inTransaction(async (tx) => {
      await keepEventFromBeingDeleted(tx);
      const pruning = watched(prune());
      await gates.untilAllWait([pruning]);
      lock.release();
      await gates.untilAllWait([pruning, resending]);
      return { pruning };
    });

    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    const outcome = await resending.result;
    await expectNothingResent(
      outcome.status === "fulfilled" ? outcome.value : outcome.reason,
    );
  });
});
