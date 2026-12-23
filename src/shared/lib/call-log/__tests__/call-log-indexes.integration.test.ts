import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";

const KEY_ONE = "0190a000-0000-7000-8000-0000000000c1";
const KEY_TWO = "0190a000-0000-7000-8000-0000000000c2";

type Plan = { "QUERY PLAN": string }[];

function textOf(plan: Plan): string {
  return plan.map((line) => line["QUERY PLAN"]).join("\n");
}

describe("indexes of the call log with 200,000 rows of two keys", () => {
  let organizationId: string;

  beforeAll(async () => {
    await resetDatabase();
    ({ id: organizationId } = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    }));
    await prisma.$executeRaw`
      INSERT INTO api_call_logs
        (id, organization_id, credential_type, credential_id, operation, method,
         status, outcome, duration_ms, correlation_id, created_at)
      SELECT gen_random_uuid(), ${organizationId}::uuid, 'api_key',
        CASE WHEN number % 2 = 0 THEN ${KEY_ONE} ELSE ${KEY_TWO} END,
        'organization.read', 'GET', 200,
        CASE WHEN number % 2000 < 2 THEN 'rate_limited' ELSE 'ok' END,
        12, gen_random_uuid()::text,
        now() - number * interval '13 seconds'
      FROM generate_series(1, 200000) AS number`;
    await prisma.$executeRaw`ANALYZE api_call_logs`;
  }, 120_000);

  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it.each([
    "(organization_id, credential_id, created_at)",
    "(organization_id, credential_id, outcome, created_at)",
    "(created_at)",
    "(user_id)",
  ])("has one on %s", async (columns) => {
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'api_call_logs'`;

    expect(
      indexes.filter(({ indexdef }) => indexdef.endsWith(` ${columns}`)),
    ).toHaveLength(1);
  });

  it("reads a page of one key through an index", async () => {
    const plan = textOf(
      await prisma.$queryRaw<Plan>`
        EXPLAIN SELECT * FROM api_call_logs
        WHERE organization_id = ${organizationId}::uuid
          AND credential_type = 'api_key' AND credential_id = ${KEY_ONE}
          AND created_at >= now() - interval '30 days'
        ORDER BY created_at DESC, id DESC LIMIT 51`,
    );

    expect(plan).toContain("Index Scan");
    expect(plan).not.toContain("Seq Scan");
  });

  it("reads a page of a rare outcome through the index with the outcome", async () => {
    const plan = textOf(
      await prisma.$queryRaw<Plan>`
        EXPLAIN SELECT * FROM api_call_logs
        WHERE organization_id = ${organizationId}::uuid
          AND credential_type = 'api_key' AND credential_id = ${KEY_ONE}
          AND outcome = 'rate_limited'
          AND created_at >= now() - interval '30 days'
        ORDER BY created_at DESC, id DESC LIMIT 51`,
    );

    expect(plan).toMatch(/Index Cond: .*outcome/);
    expect(plan).not.toContain("Seq Scan");
  });

  it("finds the rows to clean up through the index on the time", async () => {
    const plan = textOf(
      await prisma.$queryRaw<Plan>`
        EXPLAIN DELETE FROM api_call_logs WHERE id IN (
          SELECT id FROM api_call_logs
          WHERE created_at < now() - interval '30 days' LIMIT 5000)`,
    );

    expect(plan).toMatch(/Index Cond: .*created_at/);
    expect(plan).not.toContain("Seq Scan");
  });
});
