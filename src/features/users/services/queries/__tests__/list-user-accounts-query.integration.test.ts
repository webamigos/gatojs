import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";
import { configureLogging, type LogRecord } from "@gatojs/observability";
import type { Prisma } from "@/generated/prisma/client";

const { currentHeaders, reads } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
  reads: {
    rowsPerRead: [] as number[],
    failUserReads: false,
    afterRead: () => {},
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/english-translations"))
      .englishIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
// WHY: an extra layer over the real client; the tenant guard below it still checks every query.
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  return {
    ...original,
    prisma: original.prisma.$extends({
      query: {
        user: {
          async findMany({ args, query }) {
            const rows = await query(
              reads.failUserReads
                ? { ...args, where: { AND: [args.where ?? {}, { id: "x" }] } }
                : args,
            );
            reads.rowsPerRead.push(rows.length);
            reads.afterRead();
            return rows;
          },
          async count({ args, query }) {
            const total = await query(args);
            reads.afterRead();
            return total;
          },
        },
        member: {
          async findMany({ args, query }) {
            const rows = await query(args);
            reads.rowsPerRead.push(rows.length);
            reads.afterRead();
            return rows;
          },
        },
      },
    }),
  };
});

import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { listUserAccountsQuery } from "../user-account-queries";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const YESTERDAY = new Date("2026-06-14T12:00:00.000Z");
const TOMORROW = new Date("2026-06-16T12:00:00.000Z");

type NewUser = Partial<Prisma.UserCreateManyInput> & { name: string };

let acme: { id: string };
let beta: { id: string };
let root: { id: string };
let activeOrganizationId: string;

async function signInAs(
  userId: string,
  organizationId: string | null,
): Promise<void> {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
  activeOrganizationId = organizationId ?? acme.id;
}

function list(input: unknown = {}) {
  return runInRequestOrganization(
    { organizationId: activeOrganizationId },
    () => listUserAccountsQuery(input),
  );
}

async function namesIn(input: unknown): Promise<string[]> {
  return (await list(input)).items.map((user) => user.name);
}

function idOf(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
}

function twoDigits(number: number): string {
  return String(number).padStart(2, "0");
}

async function addUsers(users: NewUser[]): Promise<void> {
  await prisma.user.createMany({
    data: users.map((user, index) => ({
      email: `account-${index}@acme.test`,
      emailVerified: true,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      ...user,
    })),
  });
}

async function join(
  organization: { id: string },
  name: string,
  role: string,
  createdAt = new Date("2026-02-01T00:00:00.000Z"),
): Promise<void> {
  const { id: userId } = await prisma.user.findFirstOrThrow({
    where: { name },
    select: { id: true },
  });
  await prisma.member.create({
    data: { organizationId: organization.id, userId, role, createdAt },
  });
}

async function addAnnBobCidDan(): Promise<void> {
  await addUsers([
    { name: "Ann", banned: true, banReason: "spam", banExpires: null },
    { name: "Bob", banned: true, banReason: "rude", banExpires: TOMORROW },
    { name: "Cid", banned: true, banReason: "old", banExpires: YESTERDAY },
    { name: "Dan", banned: null },
  ]);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  currentHeaders.value = new Headers();
  await resetDatabase();
  root = await createUser({ email: "root@web.test", role: "admin" });
  await prisma.user.update({
    where: { id: root.id },
    data: { name: "Root", createdAt: new Date("2020-01-01T00:00:00.000Z") },
  });
  acme = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-02T00:00:00.000Z"),
    members: [{ userId: root.id, role: "member" }],
  });
  beta = await createOrganization({
    name: "Beta",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: root.id, role: "member" }],
  });
  await signInAs(root.id, acme.id);
  reads.rowsPerRead = [];
  reads.failUserReads = false;
  reads.afterRead = () => {};
});

afterEach(() => {
  reads.failUserReads = false;
  reads.afterRead = () => {};
  configureLogging({});
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("listUserAccountsQuery: pages", () => {
  async function addPeople(count: number): Promise<void> {
    await addUsers(
      Array.from({ length: count }, (_, index) => ({
        name: `Person ${String(index + 1).padStart(3, "0")}`,
      })),
    );
  }

  it.each([[undefined], [{}], [null], ["Person 001"]])(
    "120 accounts and the input %j give the 50 newest",
    async (input) => {
      await addPeople(119);

      const { items, ...summary } = await list(input);

      expect(summary).toEqual({
        totalItems: 120,
        totalPages: 3,
        currentPage: 1,
        pageSize: 50,
      });
      expect(items).toHaveLength(50);
      expect(items[0]?.name).toBe("Person 119");
      expect(items[1]?.name).toBe("Person 118");
      expect(items[49]?.name).toBe("Person 070");
    },
  );

  it.each([["3"], ["9"]])(
    "page %s of 120 accounts is the last page with the 20 oldest",
    async (page) => {
      await addPeople(119);

      const { items, currentPage, totalPages } = await list({ page });

      expect({ currentPage, totalPages }).toEqual({
        currentPage: 3,
        totalPages: 3,
      });
      expect(items).toHaveLength(20);
      expect(items[0]?.name).toBe("Person 019");
      expect(items[18]?.name).toBe("Person 001");
      expect(items[19]?.name).toBe("Root");
    },
  );

  it.each([
    ["createdAt", 25],
    ["name", 25],
    ["status", 25],
    ["organizationRole", 25],
  ])(
    "sorted by %s it reads no more than the %i rows of the page",
    async (sortBy, pageSize) => {
      await addPeople(119);

      const { items } = await list({ sortBy, pageSize, page: 2 });

      expect(items).toHaveLength(25);
      expect(reads.rowsPerRead.length).toBeGreaterThan(0);
      expect(reads.rowsPerRead.filter((rows) => rows > 25)).toEqual([]);
    },
  );
});

describe("listUserAccountsQuery: search", () => {
  it("finds a part of the name or of the email in any case", async () => {
    await addUsers([
      { name: "Jan Nowak", email: "jan@acme.test" },
      { name: "Piotr", email: "nowak@acme.test" },
      { name: "Ann Kowal", email: "ann@acme.test" },
    ]);

    const { items, totalItems } = await list({ search: "NOWAK" });

    expect(items.map((user) => user.name)).toEqual(["Piotr", "Jan Nowak"]);
    expect(totalItems).toBe(2);
  });

  it.each([
    ["jan_k", ["Mail underscore", "jan_k"]],
    ["50%", ["Mail percent", "50% off"]],
    ["a\\b", ["a\\b"]],
  ])(
    "reads %s as plain text in the name and the email",
    async (search, names) => {
      await addUsers([
        { name: "jan_k" },
        { name: "janxk" },
        { name: "50% off" },
        { name: "500 off" },
        { name: "a\\b" },
        { name: "ab" },
        { name: "Mail underscore", email: "jan_k@acme.test" },
        { name: "Mail letter", email: "janyk@acme.test" },
        { name: "Mail percent", email: "50%@acme.test" },
        { name: "Mail digit", email: "509@acme.test" },
      ]);

      expect(await namesIn({ search })).toEqual(names);
    },
  );

  it("does not search the role, the ban reason or the organization role", async () => {
    await addUsers([
      {
        name: "Ann",
        role: "superadmin",
        banned: true,
        banReason: "superadmin",
      },
    ]);
    await join(acme, "Ann", "superadmin");

    expect(await namesIn({ search: "superadmin" })).toEqual([]);
  });

  it("shows everybody for a search with a null character", async () => {
    await addUsers([{ name: "Ann" }]);

    expect(await namesIn({ search: "Ann\u0000" })).toEqual(["Ann", "Root"]);
  });

  it.each([
    ["status", "asc", ["Jan active", "Jan suspended"]],
    ["status", "desc", ["Jan suspended", "Jan active"]],
    ["organizationRole", "asc", ["Jan active", "Jan suspended"]],
    ["organizationRole", "desc", ["Jan suspended", "Jan active"]],
  ])(
    "searches both groups when sorted by %s %s",
    async (sortBy, sortDir, names) => {
      await addUsers([
        { name: "Jan suspended", banned: true },
        { name: "Ann suspended", banned: true },
        { name: "Jan active", banned: false },
        { name: "Ann active", banned: false },
      ]);
      await join(acme, "Jan suspended", "admin");
      await join(acme, "Ann suspended", "admin");

      const { items, totalItems } = await list({
        search: "jan",
        sortBy,
        sortDir,
      });

      expect(items.map((user) => user.name)).toEqual(names);
      expect(totalItems).toBe(2);
    },
  );
});

describe("listUserAccountsQuery: status", () => {
  it("suspended means a ban without end or with an end ahead", async () => {
    await addAnnBobCidDan();

    const { items, totalItems } = await list({ status: "suspended" });

    expect(items.map((user) => user.name)).toEqual(["Bob", "Ann"]);
    expect(totalItems).toBe(2);
  });

  it("a ban that ends right now still counts, one that ended a millisecond ago does not", async () => {
    await addUsers([
      { name: "Now", banned: true, banExpires: NOW },
      {
        name: "Just ended",
        banned: true,
        banExpires: new Date("2026-06-15T11:59:59.999Z"),
      },
    ]);

    expect(await namesIn({ status: "suspended" })).toEqual(["Now"]);
    expect(await namesIn({ sortBy: "status", sortDir: "asc" })).toEqual([
      "Just ended",
      "Root",
      "Now",
    ]);
  });

  it("an end date left on an account that is not banned suspends nobody", async () => {
    await addUsers([
      { name: "Not banned", banned: false, banExpires: TOMORROW },
      { name: "Never set", banned: null, banExpires: TOMORROW },
    ]);

    expect(await namesIn({ status: "suspended" })).toEqual([]);
    expect(await namesIn({ sortBy: "status", sortDir: "desc" })).toEqual([
      "Never set",
      "Not banned",
      "Root",
    ]);
  });

  it.each([
    ["asc", ["Dan", "Cid", "Root", "Bob", "Ann"]],
    ["desc", ["Bob", "Ann", "Dan", "Cid", "Root"]],
  ])(
    "sorted by status %s each group has the newest first",
    async (sortDir, names) => {
      await addAnnBobCidDan();

      const { items, totalItems } = await list({ sortBy: "status", sortDir });

      expect(items.map((user) => user.name)).toEqual(names);
      expect(totalItems).toBe(5);
    },
  );

  describe("60 active and 5 suspended accounts", () => {
    beforeEach(async () => {
      await addUsers([
        ...Array.from({ length: 5 }, (_, index) => ({
          name: `Suspended ${index + 1}`,
          email: `suspended-${index}@acme.test`,
          banned: true,
        })),
        ...Array.from({ length: 59 }, (_, index) => ({
          name: `Active ${twoDigits(index + 1)}`,
        })),
      ]);
    });

    it("page 2 has the last 10 active, then the 5 suspended", async () => {
      const { items, ...summary } = await list({ sortBy: "status", page: 2 });

      expect(summary).toEqual({
        totalItems: 65,
        totalPages: 2,
        currentPage: 2,
        pageSize: 50,
      });
      expect(items.map((user) => user.name)).toEqual([
        "Active 09",
        "Active 08",
        "Active 07",
        "Active 06",
        "Active 05",
        "Active 04",
        "Active 03",
        "Active 02",
        "Active 01",
        "Root",
        "Suspended 5",
        "Suspended 4",
        "Suspended 3",
        "Suspended 2",
        "Suspended 1",
      ]);
    });

    it("page 1 the other way round starts with the 5 suspended", async () => {
      const { items } = await list({ sortBy: "status", sortDir: "desc" });

      expect(items).toHaveLength(50);
      expect(items.slice(0, 6).map((user) => user.name)).toEqual([
        "Suspended 5",
        "Suspended 4",
        "Suspended 3",
        "Suspended 2",
        "Suspended 1",
        "Active 59",
      ]);
      expect(items[49]?.name).toBe("Active 15");
    });
  });

  it.each([
    ["createdAt", ["Jan suspended", "Jan member suspended"]],
    ["status", ["Jan member suspended", "Jan suspended"]],
    ["organizationRole", ["Jan suspended", "Jan member suspended"]],
  ])(
    "a search and the suspended filter must both match when sorted by %s",
    async (sortBy, names) => {
      await addUsers([
        { name: "Jan suspended", banned: true },
        { name: "Jan member suspended", banned: true },
        { name: "Jan active", banned: false },
        { name: "Jan member active", banned: null },
        { name: "Ann suspended", banned: true, email: "ann@acme.test" },
        { name: "Ann ended", banned: true, banExpires: YESTERDAY },
      ]);
      await join(acme, "Jan member suspended", "admin");
      await join(acme, "Jan member active", "admin");
      await join(acme, "Ann ended", "admin");

      const { items, totalItems } = await list({
        search: "jan",
        status: "suspended",
        sortBy,
        sortDir: "asc",
      });

      expect(items.map((user) => user.name)).toEqual(names);
      expect(totalItems).toBe(2);
    },
  );

  it.each([
    [{ status: "suspended" }, ["Ends now"]],
    [{ sortBy: "status", sortDir: "asc" }, ["Root", "Ends now"]],
    [{ sortBy: "status", sortDir: "desc" }, ["Ends now", "Root"]],
  ])(
    "time that passes between the reads of %j moves nobody",
    async (input, names) => {
      await addUsers([
        {
          name: "Ends now",
          banned: true,
          banReason: "spam",
          banExpires: NOW,
        },
      ]);
      reads.afterRead = () => vi.setSystemTime(TOMORROW);

      const { items, totalItems } = await list(input);

      expect(items.map((user) => user.name)).toEqual(names);
      expect(totalItems).toBe(names.length);
      expect(items.find((user) => user.name === "Ends now")).toMatchObject({
        suspended: true,
        banReason: "spam",
        banExpires: new Date("2026-06-15T12:00:00.000Z"),
      });
    },
  );
});

describe("listUserAccountsQuery: order", () => {
  it.each([
    ["name", "asc", ["Ann", "Bob", "Cid", "Root"]],
    ["name", "desc", ["Root", "Cid", "Bob", "Ann"]],
    ["email", "asc", ["Cid", "Ann", "Root", "Bob"]],
    ["email", "desc", ["Bob", "Root", "Ann", "Cid"]],
    ["role", "asc", ["Root", "Ann", "Cid", "Bob"]],
    ["role", "desc", ["Bob", "Cid", "Ann", "Root"]],
    ["createdAt", "asc", ["Root", "Bob", "Ann", "Cid"]],
    ["createdAt", "desc", ["Cid", "Ann", "Bob", "Root"]],
  ])("sorts by %s %s over all accounts", async (sortBy, sortDir, names) => {
    await addUsers([
      { name: "Bob", email: "z@acme.test", role: "user" },
      { name: "Ann", email: "m@acme.test", role: "superadmin" },
      { name: "Cid", email: "a@acme.test", role: "support" },
    ]);

    expect(await namesIn({ sortBy, sortDir })).toEqual(names);
  });

  it.each(["banReason", "__proto__", "id"])(
    "an unknown sort column %s gives the newest first",
    async (sortBy) => {
      await addUsers([{ name: "Zoe" }, { name: "Ann" }]);

      expect(await namesIn({ sortBy, sortDir: "desc" })).toEqual([
        "Ann",
        "Zoe",
        "Root",
      ]);
    },
  );

  it.each([
    ["name", "asc"],
    ["name", "desc"],
    ["role", "asc"],
    ["role", "desc"],
    ["status", "asc"],
    ["status", "desc"],
    ["organizationRole", "asc"],
    ["organizationRole", "desc"],
  ])("equal rows sorted by %s %s are newest first", async (sortBy, sortDir) => {
    await addUsers([
      {
        name: "Same",
        id: idOf(1),
        createdAt: new Date("2026-03-01T00:00:00.000Z"),
      },
      {
        name: "Same",
        id: idOf(3),
        createdAt: new Date("2026-03-03T00:00:00.000Z"),
      },
      {
        name: "Same",
        id: idOf(2),
        createdAt: new Date("2026-03-02T00:00:00.000Z"),
      },
    ]);

    const { items } = await list({ search: "Same", sortBy, sortDir });

    expect(items.map((user) => user.id)).toEqual([
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000001",
    ]);
  });

  it.each([
    ["name", "asc"],
    ["name", "desc"],
    ["role", "desc"],
    ["status", "asc"],
    ["status", "desc"],
    ["createdAt", "asc"],
    ["createdAt", "desc"],
    ["organizationRole", "asc"],
    ["organizationRole", "desc"],
  ])(
    "60 rows equal in everything sorted by %s %s appear once, by id",
    async (sortBy, sortDir) => {
      await addUsers(
        Array.from({ length: 60 }, (_, index) => ({
          name: "Same",
          id: idOf(60 - index),
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
        })),
      );
      const input = { search: "Same", sortBy, sortDir, pageSize: "25" };

      const first = await list({ ...input, page: "1" });
      const second = await list({ ...input, page: "2" });
      const third = await list({ ...input, page: "3" });

      expect(first.items).toHaveLength(25);
      expect(second.items).toHaveLength(25);
      expect(third.items).toHaveLength(10);
      expect(
        new Set(
          [...first.items, ...second.items, ...third.items].map(({ id }) => id),
        ).size,
      ).toBe(60);
      expect([first.items[0]?.id, first.items[24]?.id]).toEqual([
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000025",
      ]);
      expect([second.items[0]?.id, second.items[24]?.id]).toEqual([
        "00000000-0000-4000-8000-000000000026",
        "00000000-0000-4000-8000-000000000050",
      ]);
      expect([third.items[0]?.id, third.items[9]?.id]).toEqual([
        "00000000-0000-4000-8000-000000000051",
        "00000000-0000-4000-8000-000000000060",
      ]);
    },
  );
});

describe("listUserAccountsQuery: organization role order", () => {
  it.each([
    ["asc", ["Ann", "Eve", "Bob", "Root", "Cid"]],
    ["desc", ["Cid", "Root", "Bob", "Eve", "Ann"]],
  ])(
    "%s: people outside the organization and members by role",
    async (sortDir, names) => {
      await addUsers([
        { name: "Ann" },
        { name: "Bob" },
        { name: "Cid" },
        { name: "Eve" },
      ]);
      await join(acme, "Eve", "accountant");
      await join(acme, "Bob", "admin");
      await join(acme, "Cid", "owner");

      const { items, totalItems } = await list({
        sortBy: "organizationRole",
        sortDir,
      });

      expect(items.map((user) => user.name)).toEqual(names);
      expect(totalItems).toBe(5);
    },
  );

  it.each(["asc", "desc"])(
    "%s: members with the same role are newest account first, then by id",
    async (sortDir) => {
      await addUsers([
        {
          name: "Same C",
          id: idOf(3),
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
        },
        {
          name: "Same B",
          id: idOf(2),
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
        },
        {
          name: "Same A",
          id: idOf(1),
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
        },
        {
          name: "Same newest",
          id: idOf(9),
          createdAt: new Date("2026-03-02T00:00:00.000Z"),
        },
      ]);
      await join(acme, "Same newest", "admin", YESTERDAY);
      await join(acme, "Same C", "admin", new Date("2026-04-04T00:00:00.000Z"));
      await join(acme, "Same B", "admin", new Date("2026-04-03T00:00:00.000Z"));
      await join(acme, "Same A", "admin", new Date("2026-04-05T00:00:00.000Z"));

      expect(
        await namesIn({ search: "Same", sortBy: "organizationRole", sortDir }),
      ).toEqual(["Same newest", "Same A", "Same B", "Same C"]);
    },
  );

  it.each(["asc", "desc"])(
    "%s: 60 members equal in everything appear once, by id",
    async (sortDir) => {
      const createdAt = new Date("2026-03-01T00:00:00.000Z");
      await addUsers(
        Array.from({ length: 60 }, (_, index) => ({
          name: "Same",
          id: idOf(60 - index),
          createdAt,
        })),
      );
      await prisma.member.createMany({
        data: Array.from({ length: 60 }, (_, index) => ({
          organizationId: acme.id,
          userId: idOf(60 - index),
          role: "admin",
        })),
      });
      // WHY: without statistics Postgres joins through the user index, which hides a missing id order.
      await prisma.$executeRawUnsafe("ANALYZE users, members");
      const input = {
        search: "Same",
        sortBy: "organizationRole",
        sortDir,
        pageSize: "50",
      };

      const first = await list({ ...input, page: "1" });
      const second = await list({ ...input, page: "2" });

      expect(
        new Set([...first.items, ...second.items].map(({ id }) => id)).size,
      ).toBe(60);
      expect([first.items[0]?.id, first.items[49]?.id]).toEqual([
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000050",
      ]);
      expect([second.items[0]?.id, second.items[9]?.id]).toEqual([
        "00000000-0000-4000-8000-000000000051",
        "00000000-0000-4000-8000-000000000060",
      ]);
    },
  );

  it("a page can hold the last people outside and the first members", async () => {
    await addUsers([
      { name: "Member admin" },
      { name: "Member owner" },
      ...Array.from({ length: 27 }, (_, index) => ({
        name: `Outside ${twoDigits(index + 1)}`,
      })),
    ]);
    await join(acme, "Member admin", "admin");
    await join(acme, "Member owner", "owner");

    const { items, ...summary } = await list({
      sortBy: "organizationRole",
      pageSize: "25",
      page: "2",
    });

    expect(summary).toEqual({
      totalItems: 30,
      totalPages: 2,
      currentPage: 2,
      pageSize: 25,
    });
    expect(items.map((user) => [user.name, user.organizationRole])).toEqual([
      ["Outside 02", null],
      ["Outside 01", null],
      ["Member admin", "admin"],
      ["Root", "member"],
      ["Member owner", "owner"],
    ]);
  });
});

describe("listUserAccountsQuery: one row", () => {
  it.each(["createdAt", "status", "organizationRole"])(
    "sorted by %s a suspended member has exactly the fields of the list",
    async (sortBy) => {
      await addUsers([
        {
          id: idOf(7),
          name: "Bob",
          email: "bob@acme.test",
          role: "superadmin",
          emailVerified: false,
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
          banned: true,
          banReason: "rude",
          banExpires: TOMORROW,
          twoFactorEnabled: true,
          image: "https://acme.test/bob.png",
        },
      ]);
      await join(acme, "Bob", "accountant");

      const { items } = await list({ search: "bob", sortBy });

      expect(items).toStrictEqual([
        {
          id: "00000000-0000-4000-8000-000000000007",
          name: "Bob",
          email: "bob@acme.test",
          role: "superadmin",
          emailVerified: false,
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
          suspended: true,
          banReason: "rude",
          banExpires: new Date("2026-06-16T12:00:00.000Z"),
          organizationRole: "accountant",
          twoFactorEnabled: true,
        },
      ]);
    },
  );

  it.each(["createdAt", "status", "organizationRole"])(
    "sorted by %s an ended ban leaves no reason and no date",
    async (sortBy) => {
      await addUsers([
        {
          id: idOf(8),
          name: "Cid",
          email: "cid@acme.test",
          role: "weird",
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
          banned: true,
          banReason: "old",
          banExpires: YESTERDAY,
          twoFactorEnabled: null,
        },
      ]);

      const { items } = await list({ search: "cid", sortBy });

      expect(items).toStrictEqual([
        {
          id: "00000000-0000-4000-8000-000000000008",
          name: "Cid",
          email: "cid@acme.test",
          role: "user",
          emailVerified: true,
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
          suspended: false,
          banReason: null,
          banExpires: null,
          organizationRole: null,
          twoFactorEnabled: false,
        },
      ]);
    },
  );

  it("sorted by organization role a member with an ended ban has no reason and no date", async () => {
    await addUsers([
      {
        name: "Cid",
        banned: true,
        banReason: "old",
        banExpires: YESTERDAY,
        role: "weird",
        twoFactorEnabled: null,
      },
    ]);
    await join(acme, "Cid", "owner");

    const { items } = await list({ search: "cid", sortBy: "organizationRole" });

    expect(items).toMatchObject([
      {
        name: "Cid",
        role: "user",
        suspended: false,
        banReason: null,
        banExpires: null,
        organizationRole: "owner",
        twoFactorEnabled: false,
      },
    ]);
  });
});

describe("listUserAccountsQuery: the active organization", () => {
  const EVERY_SORT = [
    ["createdAt", "desc"],
    ["status", "asc"],
    ["organizationRole", "asc"],
    ["organizationRole", "desc"],
  ] as const;

  it.each(EVERY_SORT)(
    "sorted by %s %s an owner of Beta outside Acme has no role in Acme",
    async (sortBy, sortDir) => {
      await addUsers([{ name: "Ann" }]);
      await join(beta, "Ann", "owner");

      const { items, totalItems } = await list({ sortBy, sortDir });

      expect(totalItems).toBe(2);
      expect(
        Object.fromEntries(
          items.map((user) => [user.name, user.organizationRole]),
        ),
      ).toEqual({ Ann: null, Root: "member" });
    },
  );

  it.each(EVERY_SORT)(
    "sorted by %s %s a member of both is one row with the role from Acme",
    async (sortBy, sortDir) => {
      await addUsers([{ name: "Ann" }]);
      await join(beta, "Ann", "owner");
      await join(acme, "Ann", "admin");

      const { items, totalItems } = await list({
        search: "ann",
        sortBy,
        sortDir,
      });

      expect(items.map((user) => [user.name, user.organizationRole])).toEqual([
        ["Ann", "admin"],
      ]);
      expect(totalItems).toBe(1);
    },
  );

  it("follows the active organization of the session", async () => {
    await addUsers([{ name: "Ann" }]);
    await join(beta, "Ann", "owner");
    await join(acme, "Ann", "admin");
    await signInAs(root.id, beta.id);

    const byDefault = await list({ search: "ann" });
    const byRole = await list({ search: "ann", sortBy: "organizationRole" });

    expect(byDefault.items[0]?.organizationRole).toBe("owner");
    expect(byRole.items[0]?.organizationRole).toBe("owner");
  });

  it("ignores an organization sent in the input", async () => {
    await addUsers([{ name: "Ann" }]);
    await join(beta, "Ann", "owner");

    const { items } = await list({ search: "ann", organizationId: beta.id });

    expect(items[0]?.organizationRole).toBeNull();
  });

  it("a superadmin in service mode sees the roles of that organization", async () => {
    await addUsers([{ name: "Sue", role: "superadmin" }, { name: "Ann" }]);
    await join(beta, "Ann", "owner");
    const sue = await prisma.user.findFirstOrThrow({ where: { name: "Sue" } });
    await signInAs(sue.id, beta.id);

    const { items } = await list({ sortBy: "organizationRole" });

    expect(items.map((user) => [user.name, user.organizationRole])).toEqual([
      ["Sue", null],
      ["Root", "member"],
      ["Ann", "owner"],
    ]);
  });
});

describe("listUserAccountsQuery: access", () => {
  it("does not exist for an owner of Acme who is not a global admin", async () => {
    await addUsers([{ name: "Ann" }]);
    await join(acme, "Ann", "owner");
    const ann = await prisma.user.findFirstOrThrow({ where: { name: "Ann" } });
    await signInAs(ann.id, acme.id);
    reads.rowsPerRead = [];

    await expect(list()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(reads.rowsPerRead).toEqual([]);
  });

  it("refuses an admin without an active organization", async () => {
    await signInAs(root.id, null);

    await expect(list()).rejects.toMatchObject({ name: "NoOrganizationError" });
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    currentHeaders.value = new Headers();

    await expect(list()).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("listUserAccountsQuery: a failing query", () => {
  it("puts the search text in no error and no log", async () => {
    const records: LogRecord[] = [];
    vi.stubEnv("LOG_LEVEL", "debug");
    vi.stubEnv("LOG_FORMAT", "none");
    configureLogging({
      sinks: [{ name: "test", write: (record) => void records.push(record) }],
    });
    reads.failUserReads = true;

    const error: unknown = await list({ search: "secretperson" }).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    logger.error("the users page failed", { error });

    expect(error).toMatchObject({
      name: "PrismaClientKnownRequestError",
      code: "P2007",
    });
    expect(records.map((record) => record.message)).toContain(
      "the users page failed",
    );
    expect(JSON.stringify(records)).not.toContain("secretperson");
    expect(inspect(error, { depth: null })).not.toContain("secretperson");
  });
});
