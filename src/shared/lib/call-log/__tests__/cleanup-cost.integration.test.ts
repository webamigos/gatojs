import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// WHY: Postgres counts reads per connection and publishes them later; with one connection the
// test can make it publish them before it looks.
vi.hoisted(() => {
  process.env.DATABASE_POOL_MAX = "1";
});

import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { cleanUpCallLog } from "../cleanup";

async function rowsReadSoFar(): Promise<number> {
  await prisma.$queryRaw`SELECT pg_stat_force_next_flush()::text`;
  const [stats] = await prisma.$queryRaw<{ rows: number }[]>`
    SELECT (seq_tup_read + coalesce(idx_tup_fetch, 0))::int AS rows
    FROM pg_stat_user_tables WHERE relname = 'api_call_logs'`;
  return stats?.rows ?? Number.NaN;
}

async function rowsReadBy(run: () => Promise<unknown>): Promise<number> {
  const before = await rowsReadSoFar();
  await run();
  return (await rowsReadSoFar()) - before;
}

describe("the cleanup of a call log with 200,000 rows", () => {
  beforeAll(async () => {
    await resetDatabase();
    const { id: organizationId } = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });
    await prisma.$executeRaw`
      INSERT INTO api_call_logs
        (id, organization_id, credential_type, credential_id, operation,
         outcome, correlation_id, created_at)
      SELECT gen_random_uuid(), ${organizationId}::uuid, 'api_key', 'key',
        'organization.read', 'ok', gen_random_uuid()::text,
        '2027-02-15T12:00:00.000Z'::timestamptz - number * interval '10 seconds'
      FROM generate_series(1, 200000) AS number`;
    await prisma.$executeRaw`ANALYZE api_call_logs`;
    await prisma.$executeRaw`SET max_parallel_workers_per_gather = 0`;
  }, 120_000);

  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("is measured with a counter that sees a read of the whole table", async () => {
    await expect(
      rowsReadBy(
        () =>
          prisma.$queryRaw`SELECT count(*)::int FROM api_call_logs WHERE method = 'none'`,
      ),
    ).resolves.toBe(200_000);
  });

  it("reads almost nothing when no row is past the retention period", async () => {
    let deleted = -1;
    const read = await rowsReadBy(async () => {
      deleted = await cleanUpCallLog({
        now: new Date("2027-02-15T12:00:00.000Z"),
        retentionDays: 30,
      });
    });

    expect(deleted).toBe(0);
    expect(read).toBeLessThan(10);
  });

  it("deletes all 27,200 rows past a shorter period", async () => {
    await expect(
      cleanUpCallLog({
        now: new Date("2027-02-15T12:00:00.000Z"),
        retentionDays: 20,
      }),
    ).resolves.toBe(27_200);
  });
});
