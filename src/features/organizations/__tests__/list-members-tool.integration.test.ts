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

const TOOL = "organizations.list-members";
const PAST = new Date("2020-01-01T00:00:00.000Z");
const FUTURE = new Date("2999-01-01T00:00:00.000Z");

let annaInA: Caller;
let annaInB: Caller;
let basiaInA: Caller;

interface StoredPerson {
  id: string;
  memberId?: string;
  name: string;
  role?: string;
  banned?: boolean | null;
  banExpires?: Date;
}

function idOf(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
}

async function addPeople(
  { organizationId }: Caller,
  people: StoredPerson[],
): Promise<void> {
  await prisma.user.createMany({
    data: people.map(({ id, name, banned = false, banExpires }) => ({
      id,
      name,
      email: `${id}@people.example`,
      banned,
      banExpires,
    })),
  });
  await prisma.member.createMany({
    data: people.map(({ id, memberId, role = "member" }) => ({
      id: memberId,
      organizationId,
      userId: id,
      role,
    })),
  });
}

function addNumberedPeople(caller: Caller, count: number): Promise<void> {
  return addPeople(
    caller,
    Array.from({ length: count }, (_, index) => ({
      id: idOf(index + 1),
      name: `person ${String(index + 1).padStart(2, "0")}`,
    })),
  );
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

async function namesFor(caller: Caller): Promise<unknown[]> {
  return (await callAs(caller, TOOL)).items.map(({ name }) => name);
}

beforeEach(async () => {
  await resetDatabase();
  signOut();
  const anna = await createUser({ email: "anna@a.example" });
  const basia = await createUser({ email: "basia@a.example" });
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

describe("the list of members", () => {
  it("has the user id, the name, the stored role and the suspension, without an address", async () => {
    expect(await callAs(annaInA, TOOL)).toEqual({
      items: [
        { id: annaInA.userId, name: "anna", role: "owner", suspended: false },
        { id: basiaInA.userId, name: "basia", role: "admin", suspended: false },
      ],
      hasMore: false,
    });
  });

  it("is ordered by name and then by the id of the user", async () => {
    await addPeople(annaInA, [
      { id: idOf(3), memberId: idOf(13), name: "cela" },
      { id: idOf(2), memberId: idOf(11), name: "adam" },
      { id: idOf(1), memberId: idOf(12), name: "adam" },
    ]);

    const { items } = await callAs(annaInA, TOOL);

    expect(items.map(({ id }) => id)).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
      annaInA.userId,
      basiaInA.userId,
      "00000000-0000-4000-8000-000000000003",
    ]);
  });

  it("shows a role of the project and a removed role as they are stored", async () => {
    await addPeople(annaInA, [
      { id: idOf(1), name: "a1", role: "accountant" },
      { id: idOf(2), name: "a2", role: "removed-role" },
    ]);

    expect((await callAs(annaInA, TOOL)).items.slice(0, 2)).toMatchObject([
      { name: "a1", role: "accountant" },
      { name: "a2", role: "removed-role" },
    ]);
  });

  it("marks who is suspended now", async () => {
    await addPeople(annaInA, [
      { id: idOf(1), name: "a1 for good", banned: true },
      { id: idOf(2), name: "a2 for a time", banned: true, banExpires: FUTURE },
      { id: idOf(3), name: "a3 in the past", banned: true, banExpires: PAST },
      { id: idOf(4), name: "a4 never", banned: null },
    ]);

    expect((await callAs(annaInA, TOOL)).items.slice(0, 4)).toMatchObject([
      { name: "a1 for good", suspended: true },
      { name: "a2 for a time", suspended: true },
      { name: "a3 in the past", suspended: false },
      { name: "a4 never", suspended: false },
    ]);
  });

  it("belongs to the organization of the caller, also for one user in two", async () => {
    await addPeople(annaInB, [{ id: idOf(1), name: "zosia" }]);

    expect(await namesFor(annaInA)).toEqual(["anna", "basia"]);
    expect(await namesFor(annaInB)).toEqual(["anna", "zosia"]);
  });

  it("is the same in the browser session of the user", async () => {
    signIn(annaInB);

    expect(await callInBrowser(TOOL)).toEqual({
      items: [
        { id: annaInA.userId, name: "anna", role: "admin", suspended: false },
      ],
      hasMore: false,
    });
  });
});

describe("the guard of the list of members", () => {
  it.each(["member", "accountant"])(
    "refuses the role %s before the list is read",
    async (role) => {
      await setRole(basiaInA, role);

      const statements = await statementsOf(() =>
        expect(callAs(basiaInA, TOOL)).rejects.toBeInstanceOf(
          ModuleAccessDeniedError,
        ),
      );

      const reads = readsOf("members", statements).map(pageWindowOf);
      expect(reads).not.toContainEqual({ limit: 51, offset: 0 });
    },
  );

  it("refuses a caller without a session", async () => {
    await expect(callInBrowser(TOOL)).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("a page of members", () => {
  it("has 50 of 51 members and says that there are more", async () => {
    await addNumberedPeople(annaInB, 50);

    const { items, hasMore } = await callAs(annaInB, TOOL);

    expect(items).toHaveLength(50);
    expect(items[0]?.name).toBe("anna");
    expect(items[49]?.name).toBe("person 49");
    expect(hasMore).toBe(true);
  });

  it("from 50 has the last member and says that there are no more", async () => {
    await addNumberedPeople(annaInB, 50);

    const { items, hasMore } = await callAs(annaInB, TOOL, { offset: 50 });

    expect(items.map(({ name }) => name)).toEqual(["person 50"]);
    expect(hasMore).toBe(false);
  });

  it("with exactly 50 members says that there are no more", async () => {
    await addNumberedPeople(annaInB, 49);

    const { items, hasMore } = await callAs(annaInB, TOOL);

    expect(items).toHaveLength(50);
    expect(hasMore).toBe(false);
  });
});

describe("the SQL of the list of members", () => {
  it("orders members of one name by the user, not by the order of an index", async () => {
    const statements = await statementsOf(() => callAs(annaInA, TOOL));

    expect(
      readsOf("members", statements).map(({ text }) => text),
    ).toContainEqual(
      expect.stringMatching(/ORDER BY [^,]*"name" ASC, [^,]*"user_id" ASC/i),
    );
  });

  it("reads one row more than the page, and counts, writes and reads no address", async () => {
    await addNumberedPeople(annaInA, 5);

    const statements = await statementsOf(() =>
      callAs(annaInA, TOOL, { limit: 2, offset: 3 }),
    );

    expect(readsOf("members", statements).map(pageWindowOf)).toContainEqual({
      limit: 3,
      offset: 3,
    });
    const sql = statements.map(({ text }) => text).join("\n");
    expect(sql).not.toMatch(/\bCOUNT\(/i);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(sql).not.toContain('"email"');
  });
});
