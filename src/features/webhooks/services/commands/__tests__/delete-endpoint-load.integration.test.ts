import {
  afterAll,
  afterEach,
  beforeAll,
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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { captureLogs } from "@/test/logs";
import {
  answer,
  asOrganizationJob,
  asSystemJob,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  endpointState,
  enqueuedSubscribers,
  ORG_A,
  ORG_B,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  stalledFetch,
  systemContext,
  untilBlocked,
} from "../../../__tests__/delivery-world-fixture";
import {
  failDeleteStatement,
  forgetDeletes,
  HELD_TRANSACTION_MS,
  openGates,
  removedByStatement,
  stopWatchingDeletes,
  watchDeletes,
  watched,
  type Gates,
} from "../../../__tests__/delete-gates-fixture";
import { postgresHarness } from "../../../__tests__/postgres-harness-fixture";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  currentSession,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import { deliverWebhook } from "../../deliver";
import { fanOutWebhookEvent } from "../../fan-out";
import { pruneWebhookLog } from "../../prune";
import { deleteWebhookEndpoint } from "../endpoint-commands";

const FAILED = {
  success: false,
  code: "webhooks.failed",
  error: "The webhook change could not be saved.",
};
const NOT_FOUND = {
  success: false,
  code: "webhooks.endpoint-not-found",
  error: "Endpoint not found.",
};

async function seedLog(
  organizationId: string,
  endpointId: string,
  howMany: number,
  { status = "failed", ageInDays = 0 } = {},
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `WITH delivery AS (
      INSERT INTO webhook_deliveries
        (id, organization_id, endpoint_id, sequence, status, attempts, created_at, updated_at)
      SELECT gen_random_uuid(), $1::uuid, $2::uuid, number, $4, 1,
        now() - make_interval(days => $5::int) + make_interval(secs => number / 1000.0), now()
      FROM generate_series(1, $3::int) AS number
      RETURNING id, organization_id
    )
    INSERT INTO webhook_attempts
      (id, organization_id, delivery_id, number, started_at, duration_ms)
    SELECT gen_random_uuid(), organization_id, id, 1, now(), 90 FROM delivery`,
    organizationId,
    endpointId,
    howMany,
    status,
    ageInDays,
  );
  // WHY: when autovacuum has counted only a few rows, Postgres plans the delete of a batch as a
  // nested loop over the whole log, which takes seconds instead of milliseconds.
  await prisma.$executeRaw`ANALYZE webhook_deliveries, webhook_attempts`;
}

function deliveriesLeft(
  organizationId: string,
  endpointId: string,
): Promise<number> {
  return prisma.webhookDelivery.count({
    where: { organizationId, endpointId },
  });
}

function attemptsLeft(organizationId: string): Promise<number> {
  return prisma.webhookAttempt.count({ where: { organizationId } });
}

function endpointsLeft(organizationId: string): Promise<{ id: string }[]> {
  return prisma.webhookEndpoint.findMany({
    where: { organizationId },
    select: { id: true },
  });
}

async function whileTheLogIsLocked(
  start: () => Promise<unknown>,
  look: () => Promise<void>,
): Promise<unknown> {
  let running: Promise<unknown> = Promise.resolve();
  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM webhook_deliveries
          WHERE organization_id = ${ORG_A}::uuid FOR UPDATE`;
        running = start();
        await untilBlocked(postgresHarness, running);
        await look();
      },
      { timeout: 15_000 },
    );
  } finally {
    await running;
  }
  return running;
}

let world: World;

beforeAll(async () => {
  await watchDeletes();
});

afterAll(async () => {
  await stopWatchingDeletes();
  await prisma.$disconnect();
});

beforeEach(async () => {
  // WHY: with vi.mock, commands started together can load the real auth instead of the mock.
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => currentSession.value) as never,
  );
  world = await resetDeliveryWorld(postgresHarness);
  await forgetDeletes();
  await seedWebhookEndpoint();
  await seedWebhookEndpoint({ id: ENDPOINT_B });
  await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
  await signInAs(world.adam, world.orgA);
});

describe("deleting an endpoint with 12000 deliveries", () => {
  beforeEach(async () => {
    await seedLog(ORG_A, ENDPOINT_A, 12_000);
    await seedLog(ORG_A, ENDPOINT_B, 3);
    await seedLog(ORG_B, ENDPOINT_C, 3);
  });

  it("succeeds when one statement can't remove them all, and keeps every other log", async () => {
    expect(await deleteWebhookEndpoint({ id: ENDPOINT_A })).toEqual({
      success: true,
    });

    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await endpointsLeft(ORG_B)).toEqual([{ id: ENDPOINT_C }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_B)).toBe(3);
    expect(await deliveriesLeft(ORG_B, ENDPOINT_C)).toBe(3);
    expect(await attemptsLeft(ORG_A)).toBe(3);
    expect(await attemptsLeft(ORG_B)).toBe(3);
  }, 60_000);

  it("disables the endpoint before the first batch and reports only the delete", async () => {
    await deleteWebhookEndpoint({ id: ENDPOINT_A });

    const removed = await removedByStatement();
    expect(removed.length).toBeGreaterThanOrEqual(3);
    expect(removed.map(({ enabled }) => enabled)).not.toContain(true);
    expect(removed.map(({ enabled }) => enabled)).not.toContain(null);
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-deleted",
        payload: { endpointId: ENDPOINT_A },
      },
    ]);
    expect(enqueuedSubscribers()).toEqual([]);
    expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
      "webhook.endpoint_deleted",
    ]);
  }, 60_000);

  it("that stops at a failed batch keeps the endpoint disabled, and a second delete finishes it", async () => {
    await failDeleteStatement(2);

    expect(await deleteWebhookEndpoint({ id: ENDPOINT_A })).toEqual(FAILED);

    expect(await endpointState(ENDPOINT_A)).toMatchObject({
      enabled: false,
      disabledReason: "manual",
      disabledAt: expect.any(Date),
    });
    const left = await deliveriesLeft(ORG_A, ENDPOINT_A);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(12_000);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);

    expect(await deleteWebhookEndpoint({ id: ENDPOINT_A })).toEqual({
      success: true,
    });

    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-deleted",
        payload: { endpointId: ENDPOINT_A },
      },
    ]);
    expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
      "webhook.endpoint_deleted",
    ]);
  }, 60_000);
});

describe("deleting an endpoint next to other work", () => {
  beforeEach(async () => {
    await seedLog(ORG_A, ENDPOINT_A, 3);
  });

  it("lets no event of that time create a delivery for it", async () => {
    let enabledDuring: boolean | undefined;
    let deliveriesDuring: number | undefined;

    const deleted = await whileTheLogIsLocked(
      () => deleteWebhookEndpoint({ id: ENDPOINT_A }),
      async () => {
        enabledDuring = (await endpointState(ENDPOINT_A)).enabled;
        expect(enabledDuring).toBe(false);
        await asOrganizationJob(ORG_A, () =>
          fanOutWebhookEvent(
            {
              eventId: "0190a000-0000-7000-8000-000000000009",
              type: "uploads.deleted",
              occurredAt: "2026-12-19T10:00:00.000Z",
              data: { uploadId: "up-9" },
            },
            organizationContext(),
          ),
        );
        deliveriesDuring = await deliveriesLeft(ORG_A, ENDPOINT_A);
      },
    );

    expect(deliveriesDuring).toBe(3);
    expect(deleted).toEqual({ success: true });
    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_B)).toBe(1);
  }, 30_000);

  it("twice at the same time succeeds once and is reported once", async () => {
    const results = await whileTheLogIsLocked(
      () =>
        Promise.all([
          deleteWebhookEndpoint({ id: ENDPOINT_A }),
          deleteWebhookEndpoint({ id: ENDPOINT_A }),
        ]),
      () => new Promise((resolve) => setTimeout(resolve, 300)),
    );

    expect(results).toHaveLength(2);
    expect(results).toEqual(
      expect.arrayContaining([{ success: true }, NOT_FOUND]),
    );
    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-deleted",
        payload: { endpointId: ENDPOINT_A },
      },
    ]);
    expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
      "webhook.endpoint_deleted",
    ]);
  }, 30_000);

  it("of another organization finds nothing and leaves it enabled with its log", async () => {
    await signInAs(world.bob, world.orgB);

    expect(await deleteWebhookEndpoint({ id: ENDPOINT_A })).toEqual(NOT_FOUND);

    expect(await endpointState(ENDPOINT_A)).toMatchObject({ enabled: true });
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(3);
    expect(await attemptsLeft(ORG_A)).toBe(3);
    expect(await removedByStatement()).toEqual([]);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });
});

describe("deleting an endpoint in a race that is played step by step", () => {
  const DELETED_ONCE = [
    {
      name: "webhooks.endpoint-deleted",
      payload: { endpointId: ENDPOINT_A },
    },
  ];
  let gates: Gates;

  beforeEach(async () => {
    gates = await openGates();
  });

  afterEach(async () => {
    await gates.close();
  });

  it("with a second delete that picked the same first batch succeeds once and finds nothing once", async () => {
    await seedLog(ORG_A, ENDPOINT_A, 12_000);
    await gates.holdStatementsFrom(1);
    const deletes = [
      watched(deleteWebhookEndpoint({ id: ENDPOINT_A })),
      watched(deleteWebhookEndpoint({ id: ENDPOINT_A })),
    ];

    await gates.stepThrough(deletes, 1);
    const results = await Promise.all(deletes.map(({ result }) => result));

    expect(results).toEqual(
      expect.arrayContaining([
        { status: "fulfilled", value: { success: true } },
        { status: "fulfilled", value: NOT_FOUND },
      ]),
    );
    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
    expect(deliveredEvents()).toEqual(DELETED_ONCE);
    expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
      "webhook.endpoint_deleted",
    ]);
  }, 60_000);

  it("goes on after a batch that the daily prune left short", async () => {
    await seedLog(ORG_A, ENDPOINT_A, 12_000, { ageInDays: 40 });
    await seedLog(ORG_A, ENDPOINT_B, 3);
    await gates.hold("afterStatement", 1);
    await gates.holdStatementsFrom(3);
    const pruning = watched(
      asSystemJob(() => pruneWebhookLog({ days: 30 }, systemContext())),
    );
    await gates.untilAllWait([pruning]);
    const deleting = watched(deleteWebhookEndpoint({ id: ENDPOINT_A }));
    await gates.untilAllWait([pruning, deleting]);

    await gates.release("afterStatement", 1);
    await gates.stepThrough([pruning, deleting], 3);

    expect(await deleting.result).toEqual({
      status: "fulfilled",
      value: { success: true },
    });
    expect(await pruning.result).toMatchObject({ status: "fulfilled" });
    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_B)).toBe(3);
    expect(deliveredEvents()).toEqual(DELETED_ONCE);
  }, 60_000);

  it("does not deadlock with a 410 that is saved during a batch", async () => {
    const sending = "ffffffff-ffff-4fff-bfff-ffffffffffff";
    await seedLog(ORG_A, ENDPOINT_A, 3, { status: "pending" });
    await seedWebhookEvent();
    await seedWebhookDelivery({ id: sending, createdAt: new Date() });
    const { fetch, hasStarted, respond } = stalledFetch();
    const saving = watched(
      asOrganizationJob(ORG_A, () =>
        deliverWebhook(
          { deliveryId: sending, attempt: 1 },
          organizationContext(),
          { fetch },
        ),
      ),
    );
    await hasStarted;
    const logs = captureLogs();

    try {
      await gates.hold("row");
      const deleting = watched(deleteWebhookEndpoint({ id: ENDPOINT_A }));
      await gates.untilAllWait([deleting]);
      respond(answer(410));
      await gates.untilAllWait([deleting, saving]);
      await gates.release("row");

      expect(await deleting.result).toEqual({
        status: "fulfilled",
        value: { success: true },
      });
      expect(await saving.result).toEqual({
        status: "fulfilled",
        value: "stale",
      });
    } finally {
      logs.restore();
    }

    expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    expect(await endpointsLeft(ORG_A)).toEqual([{ id: ENDPOINT_B }]);
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
    expect(deliveredEvents()).toEqual(DELETED_ONCE);
  }, 60_000);

  it("holds the lock of the endpoint during each batch and lets it go between two", async () => {
    await seedLog(ORG_A, ENDPOINT_A, 12_000);
    await gates.hold("beforeStatement", 2, 3);
    const deleting = watched(deleteWebhookEndpoint({ id: ENDPOINT_A }));
    await gates.untilAllWait([deleting]);

    let lockedBy: number | undefined;
    let leave = () => {};
    const left = new Promise<void>((resolve) => {
      leave = resolve;
    });
    const locking = watched(
      prisma.$transaction(
        async (tx) => {
          const [backend] = await tx.$queryRaw<
            { id: number }[]
          >`SELECT pg_backend_pid() AS id`;
          await lockForOrganization(
            tx,
            ORG_A,
            "webhooks.endpoint:0190a000-0000-7000-8000-00000000e001",
          );
          lockedBy = backend?.id;
          await left;
        },
        { timeout: HELD_TRANSACTION_MS },
      ),
    );

    try {
      await gates.untilAllWait(
        [deleting, locking],
        () => lockedBy !== undefined,
      );
      expect(lockedBy, "the lock during the second batch").toBeUndefined();

      await gates.release("beforeStatement", 2);
      await vi.waitFor(() => expect(lockedBy).toBeDefined(), {
        timeout: 10_000,
        interval: 10,
      });
      await gates.untilAllWait([deleting]);

      expect(await gates.sessionsBlockedBy(lockedBy ?? 0)).toBe(1);
      expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(2000);
    } finally {
      leave();
      await gates.close();
      await Promise.all([locking.result, deleting.result]);
    }

    expect(await deleting.result).toEqual({
      status: "fulfilled",
      value: { success: true },
    });
    expect(await deliveriesLeft(ORG_A, ENDPOINT_A)).toBe(0);
  }, 60_000);
});
