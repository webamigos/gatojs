import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/api-keys/__tests__/call-log-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { Client } from "pg";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { seenQueries } from "@/test/integration/query-scopes";
import {
  callId,
  currentSession,
  DELETED_KEY,
  HOUR_AGO,
  KEY_A1,
  KEY_A2,
  KEY_B1,
  NOW,
  seedCallLogWorld,
  seedCalls,
  signInAs,
  type CallLogWorld,
  type SeededCall,
} from "../../../__tests__/call-log-world-fixture";
import {
  getApiKeyActivityQuery,
  listApiKeyCallsQuery,
  listApiKeyUsageQuery,
} from "../call-log-queries";

const EMPTY_PAGE = { items: [], nextCursor: null };

let world: CallLogWorld;

function ofA1(call: Partial<SeededCall> = {}): SeededCall {
  return {
    organizationId: world.orgA.id,
    credentialId: KEY_A1,
    createdAt: HOUR_AGO,
    ...call,
  };
}

function idsOf(page: { items: { id: string }[] }): string[] {
  return page.items.map(({ id }) => id);
}

function callLogQueries() {
  return seenQueries.filter(({ query }) => query.startsWith("ApiCallLog."));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await resetDatabase();
  currentSession.value = null;
  world = await seedCallLogWorld();
  await signInAs(world.alice, world.orgA);
  seenQueries.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the calls of the last 24 hours", () => {
  it("add up the counts of the rows and name a key that met its limit", async () => {
    await seedCalls([
      ofA1(),
      ofA1({ outcome: "rate_limited" }),
      ofA1({ outcome: "rate_limited", count: 40 }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 42, limited: true },
    });
  });

  it("add up the outcomes of a key also when the limit is met before other calls", async () => {
    await seedCalls([
      ofA1({ outcome: "rate_limited", count: 3 }),
      ofA1({ outcome: "ok", count: 2 }),
      ofA1({ outcome: "error", count: 5 }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 10, limited: true },
    });
  });

  it("leave out older rows, their limit included", async () => {
    await seedCalls([
      ofA1(),
      ofA1({
        outcome: "rate_limited",
        count: 7,
        createdAt: "2027-02-14T11:00:00.000Z",
      }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 1, limited: false },
    });
  });

  it("start 24 hours ago to the second", async () => {
    await seedCalls([
      ofA1({ count: 5, createdAt: "2027-02-14T11:59:59.000Z" }),
      ofA1({ count: 2, createdAt: "2027-02-14T12:00:01.000Z" }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 2, limited: false },
    });
  });

  it("include refused calls, which alone do not mean a limit", async () => {
    await seedCalls([
      ofA1({ outcome: "denied", reason: "revoked", status: 401, count: 40 }),
      ofA1({ outcome: "failed", status: 429 }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 41, limited: false },
    });
  });

  it("are counted for each key alone, and a key without calls is absent", async () => {
    await seedCalls([
      ofA1({ count: 3 }),
      ofA1({ credentialId: DELETED_KEY, outcome: "rate_limited", count: 4 }),
    ]);

    const usage = await listApiKeyUsageQuery();

    expect(usage[KEY_A1]).toEqual({ calls: 3, limited: false });
    expect(Object.keys(usage)).not.toContain(KEY_A2);
  });

  it("never include a row of B, not even one with the id of a key of A", async () => {
    await seedCalls([
      ofA1({ count: 3 }),
      {
        organizationId: world.orgB.id,
        credentialId: KEY_B1,
        count: 100,
        createdAt: HOUR_AGO,
      },
      {
        organizationId: world.orgB.id,
        credentialId: KEY_A1,
        outcome: "rate_limited",
        count: 100,
        createdAt: HOUR_AGO,
      },
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 3, limited: false },
    });
  });

  it("leave out another type of credential", async () => {
    await seedCalls([
      ofA1({ count: 3 }),
      ofA1({ credentialType: "oauth_client", outcome: "rate_limited" }),
    ]);

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_A1]: { calls: 3, limited: false },
    });
  });

  it("are an empty result without any call", async () => {
    await expect(listApiKeyUsageQuery()).resolves.toEqual({});
  });
});

describe("the key of an activity page", () => {
  it("has its name, with and without calls", async () => {
    await seedCalls([ofA1()]);

    await expect(getApiKeyActivityQuery(KEY_A1)).resolves.toEqual({
      name: "CRM",
    });
    await expect(getApiKeyActivityQuery(KEY_A2)).resolves.toEqual({
      name: "Warehouse",
    });
  });

  it("has no name when it is deleted and still has calls", async () => {
    await seedCalls([ofA1({ credentialId: DELETED_KEY })]);

    await expect(getApiKeyActivityQuery(DELETED_KEY)).resolves.toEqual({
      name: null,
    });
  });

  it("reads the newest call of a deleted key, so an index can find it", async () => {
    await seedCalls([ofA1({ credentialId: DELETED_KEY })]);
    const sent = vi.spyOn(Client.prototype, "query");

    await getApiKeyActivityQuery(DELETED_KEY);

    const statements = sent.mock.calls
      .map(([statement]: unknown[]) => JSON.stringify(statement))
      .filter((statement) => statement.includes("api_call_logs"));
    sent.mockRestore();
    expect(statements).toHaveLength(1);
    expect(statements[0].replaceAll("\\", "")).toMatch(
      /ORDER BY "public"\."api_call_logs"\."created_at" DESC\b/,
    );
  });

  it("is not found when it is deleted and has no calls", async () => {
    await seedCalls([ofA1()]);

    await expect(getApiKeyActivityQuery(DELETED_KEY)).resolves.toBeNull();
  });

  it("is not found when it is deleted and its calls are past the retention period", async () => {
    await seedCalls([
      ofA1({
        credentialId: DELETED_KEY,
        createdAt: "2027-01-15T12:00:00.000Z",
      }),
    ]);

    await expect(getApiKeyActivityQuery(DELETED_KEY)).resolves.toBeNull();
  });

  it("is not found when only another type of credential has the id", async () => {
    await seedCalls([
      ofA1({ credentialId: DELETED_KEY, credentialType: "oauth_client" }),
    ]);

    await expect(getApiKeyActivityQuery(DELETED_KEY)).resolves.toBeNull();
  });

  it("is not found when it belongs to B, existing or deleted", async () => {
    await seedCalls([
      {
        organizationId: world.orgB.id,
        credentialId: KEY_B1,
        createdAt: HOUR_AGO,
      },
      {
        organizationId: world.orgB.id,
        credentialId: DELETED_KEY,
        createdAt: HOUR_AGO,
      },
    ]);

    await expect(getApiKeyActivityQuery(KEY_B1)).resolves.toBeNull();
    await expect(getApiKeyActivityQuery(DELETED_KEY)).resolves.toBeNull();
  });

  it.each([
    ["text that is not a UUID", "abc"],
    ["a filter", { not: "" }],
    ["a list", [KEY_A1]],
    ["null", null],
    ["nothing", undefined],
  ])("is not found for %s", async (_name, id) => {
    await seedCalls([ofA1()]);

    await expect(getApiKeyActivityQuery(id)).resolves.toBeNull();
  });
});

describe("the calls of a key", () => {
  it("hold the columns of the page and nothing else", async () => {
    await seedCalls([
      ofA1({
        id: callId(1),
        outcome: "denied",
        reason: "revoked",
        status: 401,
        durationMs: null,
        count: 40,
      }),
    ]);

    await expect(
      listApiKeyCallsQuery({ apiKeyId: KEY_A1 }),
    ).resolves.toStrictEqual({
      items: [
        {
          id: "0190a000-0000-7000-8000-000000000001",
          createdAt: new Date("2027-02-15T11:00:00.000Z"),
          operation: "organization.read",
          method: "GET",
          status: 401,
          outcome: "denied",
          reason: "revoked",
          durationMs: null,
          count: 40,
        },
      ],
      nextCursor: null,
    });
  });

  it("start with the newest, whatever the order of the ids", async () => {
    await seedCalls([
      ofA1({ id: callId(3), createdAt: "2027-02-15T08:00:00.000Z" }),
      ofA1({ id: callId(1), createdAt: "2027-02-15T10:00:00.000Z" }),
      ofA1({ id: callId(2), createdAt: "2027-02-15T09:00:00.000Z" }),
    ]);

    const page = await listApiKeyCallsQuery({ apiKeyId: KEY_A1 });

    expect(idsOf(page)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000002",
      "0190a000-0000-7000-8000-000000000003",
    ]);
  });

  it("of exactly 50 rows are one page without a cursor", async () => {
    await seedCalls(
      Array.from({ length: 50 }, (_, index) => ofA1({ id: callId(index + 1) })),
    );

    const page = await listApiKeyCallsQuery({ apiKeyId: KEY_A1 });

    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).toBeNull();
  });

  it("of 51 rows at the same time are 50 and then 1, each once, by id", async () => {
    await seedCalls(
      Array.from({ length: 51 }, (_, index) => ofA1({ id: callId(index + 1) })),
    );

    const first = await listApiKeyCallsQuery({ apiKeyId: KEY_A1 });
    const second = await listApiKeyCallsQuery({
      apiKeyId: KEY_A1,
      cursor: first.nextCursor,
    });

    expect(first.items).toHaveLength(50);
    expect(first.items[0].id).toBe("0190a000-0000-7000-8000-000000000051");
    expect(first.items[49].id).toBe("0190a000-0000-7000-8000-000000000002");
    expect(new Set(idsOf(first)).size).toBe(50);
    expect(first.nextCursor).not.toBeNull();
    expect(idsOf(second)).toEqual(["0190a000-0000-7000-8000-000000000001"]);
    expect(second.nextCursor).toBeNull();
  });

  it("of an outcome stay with it on the second page", async () => {
    await seedCalls([
      ...Array.from({ length: 51 }, (_, index) =>
        ofA1({ id: callId(index + 101), outcome: "denied" }),
      ),
      ofA1({ id: callId(500), createdAt: "2027-02-15T11:30:00.000Z" }),
      ofA1({ id: callId(1), createdAt: "2027-02-15T09:00:00.000Z" }),
    ]);

    const first = await listApiKeyCallsQuery({
      apiKeyId: KEY_A1,
      outcome: "denied",
    });
    const second = await listApiKeyCallsQuery({
      apiKeyId: KEY_A1,
      outcome: "denied",
      cursor: first.nextCursor,
    });

    expect(first.items).toHaveLength(50);
    expect(new Set(first.items.map(({ outcome }) => outcome))).toEqual(
      new Set(["denied"]),
    );
    expect(idsOf(second)).toEqual(["0190a000-0000-7000-8000-000000000101"]);
    expect(second.nextCursor).toBeNull();
  });

  it.each([
    ["an unknown outcome", "x"],
    ["an empty text", ""],
    ["a list", ["denied"]],
    ["a filter", { not: "ok" }],
    ["null", null],
  ])("are not filtered by %s", async (_name, outcome) => {
    await seedCalls([
      ofA1({ id: callId(2) }),
      ofA1({ id: callId(1), outcome: "denied" }),
    ]);

    const page = await listApiKeyCallsQuery({ apiKeyId: KEY_A1, outcome });

    expect(idsOf(page)).toEqual([
      "0190a000-0000-7000-8000-000000000002",
      "0190a000-0000-7000-8000-000000000001",
    ]);
  });

  it("older than the 30 days of retention are not shown before the cleanup", async () => {
    await seedCalls([
      ofA1({ id: callId(3), createdAt: "2027-01-16T12:00:00.000Z" }),
      ofA1({ id: callId(2), createdAt: "2027-01-16T11:59:59.999Z" }),
      ofA1({ id: callId(1), createdAt: "2027-01-15T12:00:00.000Z" }),
    ]);

    const page = await listApiKeyCallsQuery({ apiKeyId: KEY_A1 });

    expect(idsOf(page)).toEqual(["0190a000-0000-7000-8000-000000000003"]);
    expect(page.nextCursor).toBeNull();
  });

  it("are only those of this key, organization and type of credential", async () => {
    await seedCalls([
      ofA1({ id: callId(1) }),
      ofA1({ id: callId(2), credentialId: KEY_A2 }),
      ofA1({ id: callId(3), credentialType: "oauth_client" }),
      {
        id: callId(4),
        organizationId: world.orgB.id,
        credentialId: KEY_A1,
        createdAt: HOUR_AGO,
      },
    ]);

    const page = await listApiKeyCallsQuery({ apiKeyId: KEY_A1 });

    expect(idsOf(page)).toEqual(["0190a000-0000-7000-8000-000000000001"]);
  });

  it("of a deleted key are still there", async () => {
    await seedCalls([ofA1({ id: callId(1), credentialId: DELETED_KEY })]);

    const page = await listApiKeyCallsQuery({ apiKeyId: DELETED_KEY });

    expect(idsOf(page)).toEqual(["0190a000-0000-7000-8000-000000000001"]);
  });

  it("of a key of B are an empty page", async () => {
    await seedCalls([
      {
        organizationId: world.orgB.id,
        credentialId: KEY_B1,
        createdAt: HOUR_AGO,
      },
    ]);

    await expect(
      listApiKeyCallsQuery({ apiKeyId: KEY_B1 }),
    ).resolves.toStrictEqual(EMPTY_PAGE);
  });

  it.each([
    ["text that is not a UUID", "abc"],
    ["a filter", { not: "" }],
    ["null", null],
    ["nothing", undefined],
  ])("are an empty page for %s as the key", async (_name, apiKeyId) => {
    await seedCalls([ofA1()]);

    await expect(listApiKeyCallsQuery({ apiKeyId })).resolves.toStrictEqual(
      EMPTY_PAGE,
    );
  });
});

describe("a cursor of another list", () => {
  beforeEach(async () => {
    await seedCalls([
      ofA1({ id: callId(1), createdAt: "2027-02-15T08:00:00.000Z" }),
      ofA1({ id: callId(8), createdAt: "2027-02-15T07:30:00.000Z" }),
      ofA1({ id: callId(2), credentialId: KEY_A2 }),
      {
        id: callId(3),
        organizationId: world.orgB.id,
        credentialId: KEY_B1,
        createdAt: HOUR_AGO,
      },
      ofA1({ id: callId(4), credentialType: "oauth_client" }),
      {
        id: callId(5),
        organizationId: world.orgB.id,
        credentialId: KEY_A1,
        createdAt: HOUR_AGO,
      },
    ]);
  });

  it.each([
    ["a call of another key of A", callId(2)],
    ["a call of B", callId(3)],
    ["a call of another type of credential", callId(4)],
    ["a call of B with the id of this key", callId(5)],
    ["an unknown call", callId(999)],
    ["text that is not a UUID", "abc"],
    ["a filter", { not: "" }],
  ])("gives an empty page for %s", async (_name, cursor) => {
    await expect(
      listApiKeyCallsQuery({ apiKeyId: KEY_A1, cursor }),
    ).resolves.toStrictEqual(EMPTY_PAGE);
  });

  it("gives the older rows for a call of this list", async () => {
    await seedCalls([ofA1({ id: callId(6) })]);

    const page = await listApiKeyCallsQuery({
      apiKeyId: KEY_A1,
      cursor: callId(6),
    });

    expect(idsOf(page)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000008",
    ]);
  });

  it("gives an empty page for a call that the filter leaves out", async () => {
    await seedCalls([
      ofA1({ id: callId(6) }),
      ofA1({
        id: callId(7),
        outcome: "denied",
        createdAt: "2027-02-15T07:00:00.000Z",
      }),
      ofA1({
        id: callId(9),
        outcome: "denied",
        createdAt: "2027-02-15T06:00:00.000Z",
      }),
    ]);

    await expect(
      listApiKeyCallsQuery({
        apiKeyId: KEY_A1,
        outcome: "denied",
        cursor: callId(6),
      }),
    ).resolves.toStrictEqual(EMPTY_PAGE);
  });
});

describe("who may read the calls", () => {
  const READS: [string, () => Promise<unknown>][] = [
    ["listApiKeyUsageQuery", () => listApiKeyUsageQuery()],
    ["getApiKeyActivityQuery", () => getApiKeyActivityQuery(KEY_A1)],
    [
      "listApiKeyCallsQuery",
      () => listApiKeyCallsQuery({ apiKeyId: KEY_A1, cursor: callId(2) }),
    ],
  ];

  beforeEach(async () => {
    await seedCalls([
      ofA1({ id: callId(2) }),
      ofA1({ id: callId(1), createdAt: "2027-02-15T10:00:00.000Z" }),
      ofA1({ id: callId(3), credentialId: DELETED_KEY }),
      {
        id: callId(4),
        organizationId: world.orgB.id,
        credentialId: KEY_B1,
        count: 9,
        createdAt: HOUR_AGO,
      },
    ]);
    seenQueries.length = 0;
  });

  it.each(READS)("%s refuses a member", async (_name, read) => {
    await signInAs(world.carol, world.orgA);

    await expect(read()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(callLogQueries()).toEqual([]);
  });

  it.each(READS)("%s sends a visitor to sign in", async (_name, read) => {
    currentSession.value = null;

    await expect(read()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(callLogQueries()).toEqual([]);
  });

  it("an admin of A reads the calls of A", async () => {
    await signInAs(world.adam, world.orgA);

    await expect(getApiKeyActivityQuery(KEY_A1)).resolves.toEqual({
      name: "CRM",
    });
    expect(idsOf(await listApiKeyCallsQuery({ apiKeyId: KEY_A1 }))).toEqual([
      "0190a000-0000-7000-8000-000000000002",
      "0190a000-0000-7000-8000-000000000001",
    ]);
  });

  it("a superadmin in service mode in B reads the calls of B alone", async () => {
    await signInAs(world.superadmin, world.orgB, { role: "superadmin" });

    await expect(listApiKeyUsageQuery()).resolves.toEqual({
      [KEY_B1]: { calls: 9, limited: false },
    });
    await expect(getApiKeyActivityQuery(KEY_B1)).resolves.toEqual({
      name: "Shop of B",
    });
    expect(idsOf(await listApiKeyCallsQuery({ apiKeyId: KEY_B1 }))).toEqual([
      "0190a000-0000-7000-8000-000000000004",
    ]);
    await expect(getApiKeyActivityQuery(KEY_A1)).resolves.toBeNull();
  });

  it("a superadmin who acts as the owner of A reads the calls of A", async () => {
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    await expect(getApiKeyActivityQuery(KEY_A1)).resolves.toEqual({
      name: "CRM",
    });
    await expect(
      listApiKeyCallsQuery({ apiKeyId: KEY_A1 }),
    ).resolves.toMatchObject({ items: [{ id: callId(2) }, { id: callId(1) }] });
  });

  it.each([
    ["listApiKeyUsageQuery", () => listApiKeyUsageQuery()],
    ["getApiKeyActivityQuery", () => getApiKeyActivityQuery(DELETED_KEY)],
    [
      "listApiKeyCallsQuery",
      () => listApiKeyCallsQuery({ apiKeyId: KEY_A1, cursor: callId(2) }),
    ],
  ] satisfies [string, () => Promise<unknown>][])(
    "%s reads the call log in the scope of A",
    async (_name, read) => {
      await read();

      expect(
        new Set(callLogQueries().map(({ organizationId }) => organizationId)),
      ).toEqual(new Set([world.orgA.id]));
    },
  );
});
