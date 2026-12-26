import { Client } from "pg";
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
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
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
  currentSession,
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import { listWebhookDeliveries } from "../delivery-queries";

const PAGE_END = "0190a000-0000-7000-8000-00000000d050";

interface Statement {
  text: string;
  values: unknown[];
}

interface PlanNode {
  "Relation Name"?: string;
  "Actual Rows": number;
  "Actual Loops": number;
  "Rows Removed by Filter"?: number;
  Plans?: PlanNode[];
}

let world: World;
let endpointId: string;

async function seedAt(id: string, createdAt: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO webhook_deliveries
      (id, organization_id, endpoint_id, status, created_at, updated_at)
    VALUES (${id}::uuid, ${world.orgA.id}::uuid, ${endpointId}::uuid,
      'succeeded', ${createdAt}::timestamptz, now())`;
}

async function seedNewer(howMany: number): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO webhook_deliveries
      (id, organization_id, endpoint_id, status, created_at, updated_at)
    SELECT gen_random_uuid(), ${world.orgA.id}::uuid, ${endpointId}::uuid,
      'succeeded', '2026-12-19T11:00:00Z'::timestamptz + number * interval '1 second',
      now()
    FROM generate_series(1, ${howMany}::int) AS number`;
}

async function pageAfter(cursor: string) {
  return listWebhookDeliveries({ endpointId, cursor });
}

async function listStatementOf(cursor: string): Promise<Statement> {
  const send = vi.spyOn(Client.prototype, "query");
  await pageAfter(cursor);
  const statements = send.mock.calls
    .map(([sent]) => sent as unknown as Statement)
    .filter(
      ({ text }) => /webhook_deliveries/.test(text) && /ORDER BY/i.test(text),
    );
  send.mockRestore();
  expect(statements).toHaveLength(1);
  return statements[0]!;
}

function deliveriesRead(node: PlanNode): number {
  const own =
    node["Relation Name"] === "webhook_deliveries"
      ? (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) *
        node["Actual Loops"]
      : 0;
  return (node.Plans ?? []).reduce(
    (total, child) => total + deliveriesRead(child),
    own,
  );
}

async function planOf({ text, values }: Statement): Promise<PlanNode> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      `EXPLAIN (ANALYZE, FORMAT JSON) ${text}`,
      values,
    );
    return rows[0]["QUERY PLAN"][0].Plan as PlanNode;
  } finally {
    await client.end();
  }
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  world = await seedWorld();
  ({ id: endpointId } = await seedEndpoint(world.orgA.id));
  await signInAs(world.alice, world.orgA);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("older webhook deliveries around a page border inside one millisecond", () => {
  beforeEach(async () => {
    await seedNewer(47);
    for (const [id, createdAt] of [
      ["0190a000-0000-7000-8000-00000000d048", "2026-12-19T10:00:00.124000Z"],
      ["0190a000-0000-7000-8000-00000000d049", "2026-12-19T10:00:00.123900Z"],
      [PAGE_END, "2026-12-19T10:00:00.123600Z"],
      ["0190a000-0000-7000-8000-00000000dfff", "2026-12-19T10:00:00.123599Z"],
      ["0190a000-0000-7000-8000-00000000d0a2", "2026-12-19T10:00:00.123456Z"],
      ["0190a000-0000-7000-8000-00000000d0a1", "2026-12-19T10:00:00.123456Z"],
      ["0190a000-0000-7000-8000-00000000d001", "2026-12-19T10:00:00.123000Z"],
      ["0190a000-0000-7000-8000-00000000dffe", "2026-12-19T10:00:00.122999Z"],
      ["0190a000-0000-7000-8000-00000000d002", "2026-12-18T10:00:00.999999Z"],
    ] as const) {
      await seedAt(id, createdAt);
    }
  });

  it("the first page ends inside the millisecond", async () => {
    const first = await listWebhookDeliveries({ endpointId });

    expect(first.items).toHaveLength(50);
    expect(first.items.slice(47).map(({ id }) => id)).toEqual([
      "0190a000-0000-7000-8000-00000000d048",
      "0190a000-0000-7000-8000-00000000d049",
      "0190a000-0000-7000-8000-00000000d050",
    ]);
    expect(first.nextCursor).toBe("0190a000-0000-7000-8000-00000000d050");
  });

  it("the next page has every remaining delivery once, newest microsecond first", async () => {
    const second = await pageAfter(PAGE_END);

    expect(second.items.map(({ id }) => id)).toEqual([
      "0190a000-0000-7000-8000-00000000dfff",
      "0190a000-0000-7000-8000-00000000d0a2",
      "0190a000-0000-7000-8000-00000000d0a1",
      "0190a000-0000-7000-8000-00000000d001",
      "0190a000-0000-7000-8000-00000000dffe",
      "0190a000-0000-7000-8000-00000000d002",
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it("a cursor on the last microsecond of a second loses nothing", async () => {
    await seedAt(
      "0190a000-0000-7000-8000-00000000d003",
      "2026-12-18T10:00:00.999998Z",
    );

    const last = await pageAfter("0190a000-0000-7000-8000-00000000d002");

    expect(last.items.map(({ id }) => id)).toEqual([
      "0190a000-0000-7000-8000-00000000d003",
    ]);
  });

  it("the query asks only for deliveries up to one millisecond after the cursor", async () => {
    const { text, values } = await listStatementOf(PAGE_END);

    expect(text).toMatch(/"created_at" <=? \$\d/);
    expect(values).toContainEqual(
      expect.stringMatching(/^2026-12-19[ T]10:00:00\.124/),
    );
  });
});

describe("older webhook deliveries of one fan-out", () => {
  it("three pages show 120 deliveries of the same microsecond once each", async () => {
    await prisma.$executeRaw`
      INSERT INTO webhook_deliveries
        (id, organization_id, endpoint_id, status, created_at, updated_at)
      SELECT ('0190a000-0000-7000-8000-000000000' || (number + 100))::uuid,
        ${world.orgA.id}::uuid, ${endpointId}::uuid, 'succeeded',
        '2026-12-19T10:00:00.123456Z'::timestamptz, now()
      FROM generate_series(1, 120) AS number`;

    const first = await listWebhookDeliveries({ endpointId });
    const second = await pageAfter(first.nextCursor ?? "");
    const third = await pageAfter(second.nextCursor ?? "");

    expect(
      [first, second, third].map(({ items, nextCursor }) => ({
        size: items.length,
        first: items[0]?.id,
        last: items.at(-1)?.id,
        nextCursor,
      })),
    ).toEqual([
      {
        size: 50,
        first: "0190a000-0000-7000-8000-000000000220",
        last: "0190a000-0000-7000-8000-000000000171",
        nextCursor: "0190a000-0000-7000-8000-000000000171",
      },
      {
        size: 50,
        first: "0190a000-0000-7000-8000-000000000170",
        last: "0190a000-0000-7000-8000-000000000121",
        nextCursor: "0190a000-0000-7000-8000-000000000121",
      },
      {
        size: 20,
        first: "0190a000-0000-7000-8000-000000000120",
        last: "0190a000-0000-7000-8000-000000000101",
        nextCursor: null,
      },
    ]);
    expect(
      new Set(
        [first, second, third].flatMap(({ items }) =>
          items.map(({ id }) => id),
        ),
      ).size,
    ).toBe(120);
  });
});

describe("older webhook deliveries in a long log", () => {
  it("does not read the deliveries that are newer than the cursor", async () => {
    await seedNewer(5000);
    await seedAt(PAGE_END, "2026-12-19T10:00:00.123600Z");
    await seedAt(
      "0190a000-0000-7000-8000-00000000d051",
      "2026-12-19T10:00:00.123000Z",
    );
    await prisma.$executeRaw`ANALYZE webhook_deliveries`;

    const plan = await planOf(await listStatementOf(PAGE_END));

    expect(deliveriesRead(plan)).toBeLessThan(20);
  });
});
