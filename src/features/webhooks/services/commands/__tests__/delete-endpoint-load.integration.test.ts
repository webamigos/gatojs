import {
  afterAll,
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
import {
  asOrganizationJob,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  endpointState,
  enqueuedSubscribers,
  ORG_A,
  ORG_B,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookEndpoint,
  untilBlocked,
} from "../../../__tests__/delivery-world-fixture";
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
import { fanOutWebhookEvent } from "../../fan-out";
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

// WHY: the pool sets its own statement_timeout, and a real one depends on the speed of the machine.
// The trigger cancels a statement as Postgres does once it removes more than 5000 deliveries,
// also when the statement is the cascade of another delete.
const WATCH_DELETES = [
  "CREATE TABLE test_delivery_deletes (id serial PRIMARY KEY, removed int, enabled boolean)",
  "CREATE TABLE test_delivery_delete_failure (at_statement int)",
  "CREATE SEQUENCE test_delivery_delete_statements",
  `CREATE FUNCTION test_watch_delivery_deletes() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    removed_rows int;
    is_enabled boolean;
  BEGIN
    SELECT count(*) INTO removed_rows FROM removed;
    IF removed_rows = 0 THEN
      RETURN NULL;
    END IF;
    IF removed_rows > 5000 THEN
      RAISE EXCEPTION 'canceling statement due to statement timeout' USING ERRCODE = '57014';
    END IF;
    IF nextval('test_delivery_delete_statements') = (SELECT at_statement FROM test_delivery_delete_failure) THEN
      RAISE EXCEPTION 'the batch failed';
    END IF;
    SELECT bool_or(enabled) INTO is_enabled FROM webhook_endpoints
      WHERE id IN (SELECT endpoint_id FROM removed);
    INSERT INTO test_delivery_deletes (removed, enabled) VALUES (removed_rows, is_enabled);
    RETURN NULL;
  END $$`,
  `CREATE TRIGGER test_watch_delivery_deletes AFTER DELETE ON webhook_deliveries
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION test_watch_delivery_deletes()`,
];
const STOP_WATCHING = [
  "DROP TRIGGER IF EXISTS test_watch_delivery_deletes ON webhook_deliveries",
  "DROP FUNCTION IF EXISTS test_watch_delivery_deletes()",
  "DROP TABLE IF EXISTS test_delivery_deletes, test_delivery_delete_failure",
  "DROP SEQUENCE IF EXISTS test_delivery_delete_statements",
];

async function runStatements(statements: readonly string[]): Promise<void> {
  for (const statement of statements) {
    await prisma.$executeRawUnsafe(statement);
  }
}

function batches(): Promise<{ removed: number; enabled: boolean | null }[]> {
  return prisma.$queryRawUnsafe(
    "SELECT removed, enabled FROM test_delivery_deletes ORDER BY id",
  );
}

async function seedLog(
  organizationId: string,
  endpointId: string,
  howMany: number,
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `WITH delivery AS (
      INSERT INTO webhook_deliveries
        (id, organization_id, endpoint_id, sequence, status, attempts, updated_at)
      SELECT gen_random_uuid(), $1::uuid, $2::uuid, number, 'failed', 1, now()
      FROM generate_series(1, $3::int) AS number
      RETURNING id, organization_id
    )
    INSERT INTO webhook_attempts
      (id, organization_id, delivery_id, number, started_at, duration_ms)
    SELECT gen_random_uuid(), organization_id, id, 1, now(), 90 FROM delivery`,
    organizationId,
    endpointId,
    howMany,
  );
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
  await runStatements(STOP_WATCHING);
  await runStatements(WATCH_DELETES);
});

afterAll(async () => {
  await runStatements(STOP_WATCHING);
  await prisma.$disconnect();
});

beforeEach(async () => {
  // WHY: with vi.mock, commands started together can load the real auth instead of the mock.
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => currentSession.value) as never,
  );
  world = await resetDeliveryWorld(postgresHarness);
  await runStatements([
    "TRUNCATE test_delivery_deletes, test_delivery_delete_failure",
    "ALTER SEQUENCE test_delivery_delete_statements RESTART",
  ]);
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

    const removed = await batches();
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
    await prisma.$executeRawUnsafe(
      "INSERT INTO test_delivery_delete_failure VALUES (2)",
    );

    expect(await deleteWebhookEndpoint({ id: ENDPOINT_A })).toEqual(FAILED);

    expect(await endpointState(ENDPOINT_A)).toMatchObject({ enabled: false });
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
    expect(await batches()).toEqual([]);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });
});
