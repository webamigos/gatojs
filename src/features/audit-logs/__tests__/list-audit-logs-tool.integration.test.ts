import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowa" },
        permissions: [],
      },
      manager: {
        base: "admin",
        label: { en: "Manager", pl: "Kierowniczka" },
        permissions: [],
      },
    },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock(
  "@/shared/lib/auth",
  async () =>
    (await import("@/shared/lib/mcp-tools/__tests__/tool-caller-fixture"))
      .authOfTheSession,
);

import type { Prisma } from "@/generated/prisma/client";
import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  callAs,
  callInBrowser,
  pageWindowOf,
  readsOf,
  signIn,
  signOut,
  statementsOf,
  type Caller,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";

const TOOL = "audit-logs.list";
const NOON = "2026-12-01T12:00:00.000Z";

let annaInA: Caller;
let annaInB: Caller;
let basiaInA: Caller;
let supportId: string;

type StoredEntry = Partial<
  Omit<Prisma.AuditLogCreateManyInput, "organizationId" | "createdAt">
> & { createdAt?: string };

async function storeEntries(
  { organizationId }: Caller,
  entries: StoredEntry[],
): Promise<void> {
  await prisma.auditLog.createMany({
    data: entries.map(({ createdAt, ...entry }) => ({
      action: "member.invited",
      entityType: "member",
      ...entry,
      organizationId,
      createdAt: new Date(createdAt ?? NOON),
    })),
  });
}

function storeNumberedEntries(caller: Caller, count: number): Promise<void> {
  return storeEntries(
    caller,
    Array.from({ length: count }, (_, index) => ({
      entityId: `entry-${index + 1}`,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, index + 1)).toISOString(),
    })),
  );
}

async function storeMoments(
  caller: Caller,
  moments: readonly string[],
): Promise<void> {
  await storeEntries(
    caller,
    moments.map((createdAt) => ({ createdAt })),
  );
}

async function momentsFor(
  caller: Caller,
  input: Record<string, unknown>,
): Promise<unknown[]> {
  return (await callAs(caller, TOOL, input)).items.map(
    ({ createdAt }) => createdAt,
  );
}

async function setTimezone(
  { organizationId: id }: Caller,
  timezone: string,
): Promise<void> {
  await prisma.organization.update({ where: { id }, data: { timezone } });
}

async function setRole(
  { organizationId, userId }: Caller,
  role: string,
): Promise<void> {
  await prisma.member.updateMany({
    where: { organizationId, userId },
    data: { role },
  });
}

beforeEach(async () => {
  await resetDatabase();
  signOut();
  const anna = await createUser({ email: "anna@a.example" });
  const basia = await createUser({ email: "basia@a.example" });
  supportId = (
    await createUser({ email: "support@team.example", role: "superadmin" })
  ).id;
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const orgA = await createOrganization({
    name: "Org A",
    createdAt,
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt,
    members: [{ userId: anna.id, role: "admin" }],
  });
  annaInA = { userId: anna.id, organizationId: orgA.id };
  annaInB = { userId: anna.id, organizationId: orgB.id };
  basiaInA = { userId: basia.id, organizationId: orgA.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of audit entries", () => {
  it("has who did what and when, without the changed data", async () => {
    await storeEntries(annaInA, [
      {
        id: "0190a000-0000-7000-8000-000000000101",
        userId: annaInA.userId,
        action: "member.role_changed",
        entityId: "member-1",
        oldData: { role: "secret-before" },
        newData: { role: "secret-after" },
        correlationId: "correlation-1",
        credentialId: "credential-1",
      },
    ]);

    expect(await callAs(basiaInA, TOOL)).toEqual({
      items: [
        {
          id: "0190a000-0000-7000-8000-000000000101",
          createdAt: "2026-12-01T12:00:00.000Z",
          action: "member.role_changed",
          entityType: "member",
          entityId: "member-1",
          actor: "anna",
        },
      ],
      hasMore: false,
    });
  });

  it("starts with the newest entry", async () => {
    await storeMoments(annaInA, [
      "2026-12-02T00:00:00.000Z",
      "2026-12-03T00:00:00.000Z",
      "2026-12-01T00:00:00.000Z",
    ]);

    expect(await momentsFor(annaInA, {})).toEqual([
      "2026-12-03T00:00:00.000Z",
      "2026-12-02T00:00:00.000Z",
      "2026-12-01T00:00:00.000Z",
    ]);
  });

  it("has the lowest id first among entries of one moment", async () => {
    await storeEntries(annaInA, [
      { id: "0190a000-0000-7000-8000-000000000102" },
      { id: "0190a000-0000-7000-8000-000000000103" },
      { id: "0190a000-0000-7000-8000-000000000101" },
    ]);

    const { items } = await callAs(annaInA, TOOL);

    expect(items.map(({ id }) => id)).toEqual([
      "0190a000-0000-7000-8000-000000000101",
      "0190a000-0000-7000-8000-000000000102",
      "0190a000-0000-7000-8000-000000000103",
    ]);
  });

  it("belongs to the organization of the caller, also for one user in two and with a filter", async () => {
    await storeEntries(annaInA, [{ entityId: "of-a" }]);
    await storeEntries(annaInB, [{ entityId: "of-b" }]);
    const filter = {
      action: "member.invited",
      from: "2026-12-01",
      to: "2026-12-01",
    };

    for (const input of [{}, filter]) {
      expect((await callAs(annaInA, TOOL, input)).items).toMatchObject([
        { entityId: "of-a" },
      ]);
      expect((await callAs(annaInB, TOOL, input)).items).toMatchObject([
        { entityId: "of-b" },
      ]);
    }
  });

  it("is the same in the browser session of the user", async () => {
    await storeEntries(annaInA, [{ entityId: "of-a" }]);
    await storeEntries(annaInB, [{ entityId: "of-b" }]);
    signIn(annaInB);

    expect((await callInBrowser(TOOL)).items).toMatchObject([
      { entityId: "of-b" },
    ]);
  });
});

describe("the actor of an audit entry", () => {
  async function actorFor(
    caller: Caller,
    entry: StoredEntry,
  ): Promise<unknown> {
    await storeEntries(annaInA, [entry]);
    const { items } = await callAs(caller, TOOL);
    expect(items).toHaveLength(1);
    return items[0]?.actor;
  }

  it("is System when no user did it, as on the audit page", async () => {
    expect(await actorFor(annaInA, { userId: null })).toBe("System");
  });

  it.each([
    ["the person acted for", () => annaInA],
    ["another admin", () => basiaInA],
  ])(
    "names the support person who acted for a user to %s, as on the audit page",
    async (_name, viewer) => {
      expect(
        await actorFor(viewer(), {
          userId: annaInA.userId,
          impersonatedBy: supportId,
        }),
      ).toBe("as anna, by support");
    },
  );

  it("is only the user when the account of the support person is gone, as on the audit page", async () => {
    expect(
      await actorFor(annaInA, {
        userId: annaInA.userId,
        impersonatedBy: "0190a000-0000-4000-8000-0000000000ff",
      }),
    ).toBe("anna");
  });
});

describe("the filters of audit entries", () => {
  const AROUND_THE_FIRST_OF_DECEMBER = [
    "2026-11-30T22:59:59.999Z",
    "2026-11-30T23:00:00.000Z",
    "2026-12-01T22:59:59.999Z",
    "2026-12-01T23:00:00.000Z",
  ];

  beforeEach(() => setTimezone(annaInA, "Europe/Warsaw"));

  it("keep only the asked action", async () => {
    await storeEntries(annaInA, [
      { action: "member.invited" },
      { action: "member.removed" },
      { action: "member.removed.twice" },
    ]);

    expect(
      (await callAs(annaInA, TOOL, { action: "member.removed" })).items,
    ).toMatchObject([{ action: "member.removed" }]);
  });

  it("start a day at midnight in the timezone of the organization", async () => {
    await storeMoments(annaInA, AROUND_THE_FIRST_OF_DECEMBER);

    expect(await momentsFor(annaInA, { from: "2026-12-01" })).toEqual([
      "2026-12-01T23:00:00.000Z",
      "2026-12-01T22:59:59.999Z",
      "2026-11-30T23:00:00.000Z",
    ]);
  });

  it("have the whole last day in the timezone of the organization", async () => {
    await storeMoments(annaInA, AROUND_THE_FIRST_OF_DECEMBER);

    expect(await momentsFor(annaInA, { to: "2026-12-01" })).toEqual([
      "2026-12-01T22:59:59.999Z",
      "2026-11-30T23:00:00.000Z",
      "2026-11-30T22:59:59.999Z",
    ]);
  });

  it("allow one day, also one of 23 hours", async () => {
    await storeMoments(annaInA, [
      "2026-03-28T22:59:59.999Z",
      "2026-03-28T23:00:00.000Z",
      "2026-03-29T21:59:59.999Z",
      "2026-03-29T22:00:00.000Z",
    ]);

    expect(
      await momentsFor(annaInA, { from: "2026-03-29", to: "2026-03-29" }),
    ).toEqual(["2026-03-29T21:59:59.999Z", "2026-03-28T23:00:00.000Z"]);
  });

  it("follow the timezone of the organization that the caller acts in", async () => {
    await setTimezone(annaInB, "America/New_York");
    await storeMoments(annaInB, [
      "2026-12-01T04:59:59.999Z",
      "2026-12-01T05:00:00.000Z",
    ]);

    expect(await momentsFor(annaInB, { from: "2026-12-01" })).toEqual([
      "2026-12-01T05:00:00.000Z",
    ]);
  });

  it("accept the last day that a date can name", async () => {
    await setTimezone(annaInA, "America/New_York");
    await storeMoments(annaInA, [NOON]);

    expect(await momentsFor(annaInA, { to: "9999-12-31" })).toEqual([
      "2026-12-01T12:00:00.000Z",
    ]);
  });
});

describe("the guard of the audit entries", () => {
  it.each(["member", "accountant"])(
    "refuses the role %s before an entry is read",
    async (role) => {
      await setRole(basiaInA, role);

      const statements = await statementsOf(() =>
        expect(callAs(basiaInA, TOOL)).rejects.toBeInstanceOf(
          ModuleAccessDeniedError,
        ),
      );

      expect(readsOf("audit_logs", statements)).toEqual([]);
    },
  );

  it("lets in a role of the project that is built on admin, as the page does", async () => {
    await setRole(basiaInA, "manager");
    await storeEntries(annaInA, [{}]);

    expect((await callAs(basiaInA, TOOL)).items).toHaveLength(1);
  });

  it("is refused without a session", async () => {
    await expect(callInBrowser(TOOL)).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("a page of audit entries", () => {
  it("has 50 of 51 entries and says that there are more", async () => {
    await storeNumberedEntries(annaInA, 51);

    const { items, hasMore } = await callAs(annaInA, TOOL);

    expect(items).toHaveLength(50);
    expect(items[0]?.entityId).toBe("entry-51");
    expect(items[49]?.entityId).toBe("entry-2");
    expect(hasMore).toBe(true);
  });

  it("from 50 has the last entry and says that there are no more", async () => {
    await storeNumberedEntries(annaInA, 51);

    const { items, hasMore } = await callAs(annaInA, TOOL, { offset: 50 });

    expect(items.map(({ entityId }) => entityId)).toEqual(["entry-1"]);
    expect(hasMore).toBe(false);
  });

  it("with exactly 50 matching entries says that there are no more", async () => {
    await storeNumberedEntries(annaInA, 50);
    await storeNumberedEntries(annaInB, 3);
    await storeEntries(annaInA, [{ action: "member.removed" }]);

    const { items, hasMore } = await callAs(annaInA, TOOL, {
      action: "member.invited",
    });

    expect(items).toHaveLength(50);
    expect(hasMore).toBe(false);
  });

  it("neither repeats nor loses entries of one moment", async () => {
    await storeEntries(
      annaInA,
      Array.from({ length: 9 }, () => ({})),
    );
    const seen = new Set<unknown>();

    for (const offset of [0, 3, 6]) {
      const { items } = await callAs(annaInA, TOOL, { limit: 3, offset });
      items.forEach(({ id }) => seen.add(id));
    }

    expect(seen.size).toBe(9);
  });
});

describe("the SQL of the audit entries", () => {
  it("reads one row more than the page, and never the changed data", async () => {
    await storeEntries(annaInA, [
      { userId: annaInA.userId, impersonatedBy: supportId },
      { newData: { role: "secret-after" } },
    ]);

    const statements = await statementsOf(() =>
      callAs(annaInA, TOOL, { limit: 1, action: "member.invited" }),
    );

    const reads = readsOf("audit_logs", statements);
    expect(reads).toHaveLength(1);
    expect(reads.map(pageWindowOf)).toEqual([{ limit: 2, offset: 0 }]);
    const sql = statements.map(({ text }) => text).join("\n");
    expect(sql).not.toContain("old_data");
    expect(sql).not.toContain("new_data");
    expect(sql).not.toContain('"email"');
    expect(sql).not.toMatch(/\bCOUNT\(/i);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });
});
