import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  seedEndpoint,
  seedWorld,
  type World,
} from "../../__tests__/webhooks-world-fixture";

describe("indexes of the webhook delivery log", () => {
  let world: World;

  beforeAll(async () => {
    await resetDatabase();
    world = await seedWorld();
    const { id: endpointId } = await seedEndpoint(world.orgA.id);
    await prisma.$executeRaw`
      INSERT INTO webhook_deliveries
        (id, organization_id, endpoint_id, status, claimed_until, updated_at)
      SELECT gen_random_uuid(), ${world.orgA.id}::uuid, ${endpointId}::uuid,
        'succeeded',
        CASE WHEN number <= 5 THEN now() + interval '1 minute' END,
        now()
      FROM generate_series(1, 20000) AS number`;
    await prisma.$executeRaw`ANALYZE webhook_deliveries`;
  });

  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it.each([
    "(organization_id, claimed_until)",
    "(organization_id, status, next_attempt_at)",
    "(status, next_attempt_at)",
    "(endpoint_id, created_at)",
    "(created_by_id)",
  ])("has one on %s", async (columns) => {
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'webhook_deliveries'`;

    expect(
      indexes.filter(({ indexdef }) => indexdef.endsWith(` ${columns}`)),
    ).toHaveLength(1);
  });

  it("counts the live leases among 20 000 deliveries without reading them all", async () => {
    const plan = await prisma.$queryRaw<{ "QUERY PLAN": string }[]>`
      EXPLAIN SELECT count(*) FROM webhook_deliveries
      WHERE organization_id = ${world.orgA.id}::uuid AND claimed_until >= now()`;

    expect(plan.map((line) => line["QUERY PLAN"]).join("\n")).toContain(
      "webhook_deliveries_organization_id_claimed_until_idx",
    );
  });
});
