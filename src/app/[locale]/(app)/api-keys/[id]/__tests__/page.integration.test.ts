import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.hoisted(() => {
  process.env.CALL_LOG_RETENTION_DAYS = "7";
  process.env.API_RATE_LIMIT_PER_MINUTE = "120";
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/features/api-keys/components/api-key-activity", () => ({
  ApiKeyActivity: () => null,
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  setRequestLocale: vi.fn(),
}));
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
} from "@/features/api-keys/__tests__/call-log-world-fixture";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { seenQueries } from "@/test/integration/query-scopes";
import ApiKeyActivityPage from "../page";

const EMPTY_PAGE = { items: [], nextCursor: null };

interface ActivityProps {
  name: string | null;
  calls: { items: { id: string }[]; nextCursor: string | null };
  outcome: string | null;
  limit: number;
  retentionDays: number;
  loadOlder: (cursor: unknown) => Promise<unknown>;
}

let world: CallLogWorld;

async function openPage(
  id: string,
  outcome?: string | string[],
): Promise<ActivityProps> {
  const { props } = await ApiKeyActivityPage({
    params: Promise.resolve({ locale: "en", id }),
    searchParams: Promise.resolve(outcome === undefined ? {} : { outcome }),
  });
  return props as ActivityProps;
}

function callLogQueries() {
  return seenQueries.filter(({ query }) => query.startsWith("ApiCallLog."));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await resetDatabase();
  currentSession.value = null;
  world = await seedCallLogWorld();
  const ofA = { organizationId: world.orgA.id };
  await seedCalls([
    { ...ofA, id: callId(5), credentialId: KEY_A1, createdAt: HOUR_AGO },
    {
      ...ofA,
      id: callId(4),
      credentialId: KEY_A1,
      outcome: "denied",
      createdAt: "2027-02-15T10:00:00.000Z",
    },
    {
      ...ofA,
      id: callId(3),
      credentialId: KEY_A1,
      createdAt: "2027-02-15T09:00:00.000Z",
    },
    {
      ...ofA,
      id: callId(2),
      credentialId: KEY_A1,
      outcome: "denied",
      createdAt: "2027-02-15T08:00:00.000Z",
    },
    {
      ...ofA,
      id: callId(1),
      credentialId: KEY_A1,
      createdAt: "2027-02-07T12:00:00.000Z",
    },
    { ...ofA, id: callId(10), credentialId: KEY_A2, createdAt: HOUR_AGO },
    { ...ofA, id: callId(11), credentialId: DELETED_KEY, createdAt: HOUR_AGO },
    {
      organizationId: world.orgB.id,
      id: callId(20),
      credentialId: KEY_B1,
      createdAt: HOUR_AGO,
    },
  ]);
  await signInAs(world.alice, world.orgA);
  seenQueries.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("/api-keys/<id>", () => {
  it("shows the calls of the key with the configured limit and retention", async () => {
    const props = await openPage(KEY_A1);

    expect(props).toMatchObject({
      name: "CRM",
      limit: 120,
      retentionDays: 7,
      outcome: null,
    });
    expect(props.calls).toMatchObject({
      items: [
        { id: callId(5) },
        { id: callId(4) },
        { id: callId(3) },
        { id: callId(2) },
      ],
      nextCursor: null,
    });
  });

  it("shows a deleted key that still has calls", async () => {
    const props = await openPage(DELETED_KEY);

    expect(props.name).toBeNull();
    expect(props.calls.items).toMatchObject([{ id: callId(11) }]);
  });

  it("shows one outcome when the address names it", async () => {
    const props = await openPage(KEY_A1, "denied");

    expect(props.outcome).toBe("denied");
    expect(props.calls.items).toMatchObject([
      { id: callId(4) },
      { id: callId(2) },
    ]);
  });

  it.each([
    ["an unknown outcome", "x"],
    ["two outcomes", ["denied", "ok"]],
  ])("shows every outcome for %s", async (_name, outcome) => {
    const props = await openPage(KEY_A1, outcome);

    expect(props.outcome).toBeNull();
    expect(props.calls.items).toHaveLength(4);
  });

  it.each([
    ["a key of B", KEY_B1],
    ["an unknown key", "0190a000-0000-7000-8000-00000000ffff"],
    ["a value that is not a UUID", "abc"],
  ])("does not exist for %s", async (_name, id) => {
    await expect(openPage(id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("does not exist for a member", async () => {
    await signInAs(world.carol, world.orgA);

    await expect(openPage(KEY_A1)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(callLogQueries()).toEqual([]);
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    currentSession.value = null;

    await expect(openPage(KEY_A1)).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(callLogQueries()).toEqual([]);
  });

  it("shows the calls of B to a superadmin in service mode in B", async () => {
    await signInAs(world.superadmin, world.orgB, { role: "superadmin" });

    const props = await openPage(KEY_B1);

    expect(props.name).toBe("Shop of B");
    expect(props.calls.items).toMatchObject([{ id: callId(20) }]);
  });
});

describe("loadOlder of /api-keys/<id>", () => {
  it("reads the older calls in the scope of A", async () => {
    const { loadOlder } = await openPage(KEY_A1);
    seenQueries.length = 0;

    await expect(loadOlder(callId(4))).resolves.toMatchObject({
      items: [{ id: callId(3) }, { id: callId(2) }],
      nextCursor: null,
    });
    expect(
      new Set(callLogQueries().map(({ organizationId }) => organizationId)),
    ).toEqual(new Set([world.orgA.id]));
  });

  it("keeps the outcome of the page", async () => {
    const { loadOlder } = await openPage(KEY_A1, "denied");

    await expect(loadOlder(callId(4))).resolves.toMatchObject({
      items: [{ id: callId(2) }],
      nextCursor: null,
    });
  });

  it.each([
    ["a call of B", callId(20)],
    ["a call of another key of A", callId(10)],
    ["a value that is not a UUID", "x"],
    ["a filter", { not: "" }],
    ["a list", ["0190a000-0000-7000-8000-000000000004"]],
  ])("gives nothing for %s", async (_name, cursor) => {
    const { loadOlder } = await openPage(KEY_A1);

    await expect(loadOlder(cursor)).resolves.toStrictEqual(EMPTY_PAGE);
  });

  it("gives nothing of A after the user switched to B", async () => {
    const { loadOlder } = await openPage(KEY_A1);
    await signInAs(world.bob, world.orgB);

    await expect(loadOlder(callId(4))).resolves.toStrictEqual(EMPTY_PAGE);
  });

  it("refuses a member and reads no call", async () => {
    const { loadOlder } = await openPage(KEY_A1);
    await signInAs(world.carol, world.orgA);
    seenQueries.length = 0;

    await expect(loadOlder(callId(4))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(callLogQueries()).toEqual([]);
  });

  it("sends a visitor without a session to sign in and reads no call", async () => {
    const { loadOlder } = await openPage(KEY_A1);
    currentSession.value = null;
    seenQueries.length = 0;

    await expect(loadOlder(callId(4))).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
    expect(callLogQueries()).toEqual([]);
  });
});
