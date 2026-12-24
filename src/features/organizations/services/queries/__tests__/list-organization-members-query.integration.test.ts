import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession, memberReads } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { activeOrganizationId: string | null };
    },
  },
  memberReads: [] as number[],
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));
// WHY: an extra layer over the real client; the tenant guard below it still checks every query.
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  return {
    ...original,
    prisma: original.prisma.$extends({
      query: {
        member: {
          async findMany({ args, query }) {
            const rows = await query(args);
            memberReads.push(rows.length);
            return rows;
          },
        },
      },
    }),
  };
});

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { memberListWhere } from "../member-list-where";
import { listOrganizationMembersQuery } from "../organization-queries";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const YESTERDAY = new Date("2026-06-14T12:00:00.000Z");
const TOMORROW = new Date("2026-06-16T12:00:00.000Z");

interface Person {
  name: string;
  email?: string;
  role?: string;
  joinedAt: string;
  banned?: boolean | null;
  banExpires?: Date | null;
  banReason?: string;
}

let acme: { id: string };
let beta: { id: string };
let seeded = 0;

function idOf(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
}

function userIdOf(number: number): string {
  return idOf(1000 - number);
}

function minute(number: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, number)).toISOString();
}

function padded(number: number): string {
  return String(number).padStart(3, "0");
}

// WHY: accounts are dated in the reverse order of joining and rows are stored in the reverse order
// of ids, like the ids of accounts, so a list ordered by any of these is visibly wrong.
async function addMembers(
  organization: { id: string },
  people: Person[],
): Promise<void> {
  const first = seeded;
  seeded += people.length;
  await prisma.user.createMany({
    data: people.map((person, index) => ({
      id: userIdOf(first + index + 1),
      name: person.name,
      email: person.email ?? `account-${first + index + 1}@example.test`,
      emailVerified: true,
      createdAt: new Date(
        Date.UTC(2025, 0, 1) - Date.parse(person.joinedAt) / 1000,
      ),
      banned: person.banned === undefined ? false : person.banned,
      banExpires: person.banExpires ?? null,
      banReason: person.banReason ?? null,
    })),
  });
  await prisma.member.createMany({
    data: people
      .map((person, index) => ({
        id: idOf(first + index + 1),
        organizationId: organization.id,
        userId: userIdOf(first + index + 1),
        role: person.role ?? "member",
        createdAt: new Date(person.joinedAt),
      }))
      .toReversed(),
  });
}

async function invite(
  organization: { id: string },
  email: string,
  createdAt: string,
  status = "pending",
): Promise<void> {
  const { id: inviterId } = await prisma.user.findFirstOrThrow({
    select: { id: true },
  });
  await prisma.invitation.create({
    data: {
      organizationId: organization.id,
      inviterId,
      email,
      role: "member",
      status,
      createdAt: new Date(createdAt),
      expiresAt: TOMORROW,
    },
  });
}

function signIn(
  userId: string,
  organization: { id: string } | null,
  role = "user",
): void {
  currentSession.value = {
    user: { id: userId, role },
    session: { activeOrganizationId: organization?.id ?? null },
  };
}

function list(input: unknown = {}) {
  return runInRequestOrganization(
    {
      organizationId:
        currentSession.value?.session.activeOrganizationId ?? acme.id,
    },
    () => listOrganizationMembersQuery(input),
  );
}

async function namesIn(input: unknown = {}): Promise<string[]> {
  return (await list(input)).members.items.map((member) => member.name);
}

async function idsIn(input: unknown = {}): Promise<string[]> {
  return (await list(input)).members.items.map((member) => member.memberId);
}

beforeEach(async () => {
  await resetDatabase();
  seeded = 0;
  memberReads.length = 0;
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  acme = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  beta = await createOrganization({
    name: "Beta",
    createdAt: new Date("2026-01-02T00:00:00.000Z"),
    members: [],
  });
  signIn(userIdOf(1), acme);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("pages of the members list", () => {
  beforeEach(async () => {
    await addMembers(
      acme,
      Array.from({ length: 120 }, (_, index) => ({
        name: `Member ${padded(120 - index)}`,
        joinedAt: minute(120 - index),
      })),
    );
  });

  it("gives the 50 oldest of 120 members and reads no more rows than that", async () => {
    const { members } = await list();

    expect(members).toMatchObject({
      totalItems: 120,
      totalPages: 3,
      currentPage: 1,
      pageSize: 50,
    });
    expect(members.items).toHaveLength(50);
    expect(members.items[0]?.name).toBe("Member 001");
    expect(members.items[1]?.name).toBe("Member 002");
    expect(members.items[49]?.name).toBe("Member 050");
    expect(memberReads).toEqual([50]);
  });

  it("gives the rest on the last page", async () => {
    const names = await namesIn({ page: "3" });

    expect(names).toHaveLength(20);
    expect(names[0]).toBe("Member 101");
    expect(names[19]).toBe("Member 120");
  });

  it("shows the last page when the page is after the end", async () => {
    const { members } = await list({ page: "9" });

    expect(members.currentPage).toBe(3);
    expect(members.items[0]?.name).toBe("Member 101");
  });

  it("shows page 2 when the last person on page 3 has been removed", async () => {
    signIn(userIdOf(120), acme);
    await prisma.member.deleteMany({
      where: {
        organizationId: acme.id,
        createdAt: { gt: new Date("2026-01-01T01:41:00.000Z") },
      },
    });
    const before = (await list({ page: "3" })).members;
    expect(before.currentPage).toBe(3);
    expect(before.items.map((member) => member.name)).toEqual(["Member 101"]);

    await prisma.member.deleteMany({
      where: { organizationId: acme.id, id: before.items[0].memberId },
    });

    const after = (await list({ page: "3" })).members;
    expect(after).toMatchObject({
      totalItems: 100,
      totalPages: 2,
      currentPage: 2,
    });
    expect(after.items).toHaveLength(50);
    expect(after.items[0]?.name).toBe("Member 051");
    expect(after.items[49]?.name).toBe("Member 100");
  });

  it("gives as many rows as the chosen page size", async () => {
    const { members } = await list({ pageSize: "25", page: "2" });

    expect(members).toMatchObject({ totalPages: 5, pageSize: 25 });
    expect(members.items).toHaveLength(25);
    expect(members.items[0]?.name).toBe("Member 026");
  });
});

describe("order of the members list", () => {
  beforeEach(async () => {
    await addMembers(acme, [
      {
        name: "Cid",
        email: "b@acme.test",
        role: "owner",
        joinedAt: "2026-02-01T00:00:00.000Z",
        banned: true,
        banExpires: YESTERDAY,
      },
      {
        name: "Ann",
        email: "d@acme.test",
        role: "member",
        joinedAt: "2026-02-02T00:00:00.000Z",
        banned: true,
      },
      {
        name: "Dan",
        email: "a@acme.test",
        role: "admin",
        joinedAt: "2026-02-03T00:00:00.000Z",
        banned: null,
      },
      {
        name: "Bob",
        email: "c@acme.test",
        role: "manager",
        joinedAt: "2026-02-04T00:00:00.000Z",
        banned: true,
        banExpires: TOMORROW,
      },
    ]);
  });

  it.each([
    ["name", "asc", ["Ann", "Bob", "Cid", "Dan"]],
    ["name", "desc", ["Dan", "Cid", "Bob", "Ann"]],
    ["email", "asc", ["Dan", "Cid", "Bob", "Ann"]],
    ["email", "desc", ["Ann", "Bob", "Cid", "Dan"]],
    ["role", "asc", ["Dan", "Bob", "Ann", "Cid"]],
    ["role", "desc", ["Cid", "Ann", "Bob", "Dan"]],
    ["joinedAt", "asc", ["Cid", "Ann", "Dan", "Bob"]],
    ["joinedAt", "desc", ["Bob", "Dan", "Ann", "Cid"]],
    ["status", "asc", ["Dan", "Cid", "Bob", "Ann"]],
    ["status", "desc", ["Bob", "Ann", "Dan", "Cid"]],
  ])("sorts by %s %s", async (sortBy, sortDir, names) => {
    await expect(namesIn({ sortBy, sortDir })).resolves.toEqual(names);
  });

  it.each(["createdAt", "banExpires", "organizationId"])(
    "sorts by the join date, oldest first, when asked for %s",
    async (sortBy) => {
      await expect(namesIn({ sortBy })).resolves.toEqual([
        "Cid",
        "Ann",
        "Dan",
        "Bob",
      ]);
    },
  );

  it("gives each member the date of joining this organization", async () => {
    const { members } = await list();

    expect(members.items.map((member) => member.joinedAt)).toEqual([
      "2026-02-01T00:00:00.000Z",
      "2026-02-02T00:00:00.000Z",
      "2026-02-03T00:00:00.000Z",
      "2026-02-04T00:00:00.000Z",
    ]);
  });
});

describe("members that are equal in the chosen order", () => {
  it.each([
    ["name", "asc"],
    ["name", "desc"],
    ["role", "asc"],
    ["role", "desc"],
    ["status", "asc"],
    ["status", "desc"],
  ])(
    "come newest first and then by id when sorted by %s %s",
    async (sortBy, sortDir) => {
      await addMembers(acme, [
        { name: "Jan", joinedAt: "2026-03-01T00:00:00.000Z" },
        { name: "Jan", joinedAt: "2026-03-05T00:00:00.000Z" },
        { name: "Jan", joinedAt: "2026-03-09T00:00:00.000Z" },
        { name: "Jan", joinedAt: "2026-03-05T00:00:00.000Z" },
      ]);

      await expect(idsIn({ sortBy, sortDir })).resolves.toEqual([
        "00000000-0000-4000-8000-000000000003",
        "00000000-0000-4000-8000-000000000002",
        "00000000-0000-4000-8000-000000000004",
        "00000000-0000-4000-8000-000000000001",
      ]);
    },
  );

  it.each(["asc", "desc"])(
    "come by id when they joined together, also in the %s join date order",
    async (sortDir) => {
      await addMembers(
        acme,
        Array.from({ length: 3 }, () => ({
          name: "Jan",
          joinedAt: "2026-03-01T00:00:00.000Z",
        })),
      );

      await expect(idsIn({ sortBy: "joinedAt", sortDir })).resolves.toEqual([
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
        "00000000-0000-4000-8000-000000000003",
      ]);
    },
  );

  it.each(["name", "role", "status", "joinedAt"])(
    "appear exactly once across the pages sorted by %s",
    async (sortBy) => {
      await addMembers(
        acme,
        Array.from({ length: 60 }, () => ({
          name: "Jan",
          joinedAt: "2026-03-01T00:00:00.000Z",
        })),
      );

      const first = await idsIn({ sortBy, pageSize: "25", page: "1" });
      const second = await idsIn({ sortBy, pageSize: "25", page: "2" });
      const third = await idsIn({ sortBy, pageSize: "25", page: "3" });

      expect([first.length, second.length, third.length]).toEqual([25, 25, 10]);
      expect(new Set([...first, ...second, ...third]).size).toBe(60);
    },
  );
});

describe("search in the members list", () => {
  beforeEach(async () => {
    await addMembers(acme, [
      {
        name: "Jan Nowak",
        email: "jan@acme.test",
        joinedAt: minute(1),
        banned: true,
      },
      { name: "Piotr", email: "nowak@acme.test", joinedAt: minute(2) },
      {
        name: "Ann Kowal",
        email: "ann_k@else.test",
        joinedAt: minute(3),
        banned: true,
      },
    ]);
  });

  it.each([
    ["the name or the email, ignoring case", "NOWAK", ["Jan Nowak", "Piotr"]],
    ["a part of the email", "acme.test", ["Jan Nowak", "Piotr"]],
    ["_ as a plain character", "_", ["Ann Kowal"]],
    ["% as a plain character", "%", []],
    ["the role, which is not searched", "member", []],
    ["the organization name, which is not searched", "Beta", []],
  ])("finds by %s", async (_name, search, names) => {
    const { members } = await list({ search });

    expect(members.items.map((member) => member.name)).toEqual(names);
    expect(members.totalItems).toBe(names.length);
  });

  it.each(["name", "email", "role", "status", "joinedAt"])(
    "must match together with the suspended status when sorted by %s",
    async (sortBy) => {
      const { members } = await list({
        search: "nowak",
        status: "suspended",
        sortBy,
      });

      expect(members.items.map((member) => member.name)).toEqual(["Jan Nowak"]);
      expect(members.totalItems).toBe(1);
    },
  );
});

describe("suspended members", () => {
  beforeEach(async () => {
    await addMembers(acme, [
      {
        name: "Ann",
        joinedAt: minute(1),
        banned: true,
        banReason: "spam-reason",
      },
      {
        name: "Bob",
        joinedAt: minute(2),
        banned: true,
        banReason: "spam-reason",
        banExpires: TOMORROW,
      },
      {
        name: "Cid",
        joinedAt: minute(3),
        banned: true,
        banReason: "spam-reason",
        banExpires: YESTERDAY,
      },
      { name: "Dan", joinedAt: minute(4), banned: null },
      { name: "Eve", joinedAt: minute(5), banned: true, banExpires: NOW },
      { name: "Fay", joinedAt: minute(6), banned: false, banExpires: TOMORROW },
    ]);
  });

  it("are those without an end date and those whose end date has not passed", async () => {
    const { members } = await list({ status: "suspended" });

    expect(members.items.map((member) => member.name)).toEqual([
      "Ann",
      "Bob",
      "Eve",
    ]);
    expect(members.totalItems).toBe(3);
  });

  it.each(["asc", "desc"])(
    "are the only ones listed in the %s status order when filtered",
    async (sortDir) => {
      const { members } = await list({
        status: "suspended",
        sortBy: "status",
        sortDir,
      });

      expect(members.items.map((member) => member.name)).toEqual([
        "Eve",
        "Bob",
        "Ann",
      ]);
      expect(members.totalItems).toBe(3);
    },
  );

  it.each([{}, { sortBy: "status" }, { sortBy: "status", sortDir: "desc" }])(
    "carry the flag and nobody else does for %j",
    async (input) => {
      const { members } = await list(input);

      expect(
        Object.fromEntries(
          members.items.map((member) => [member.name, member.suspended]),
        ),
      ).toEqual({
        Ann: true,
        Bob: true,
        Cid: false,
        Dan: false,
        Eve: true,
        Fay: false,
      });
      expect(members.totalItems).toBe(6);
    },
  );

  it.each([{}, { sortBy: "status" }, { status: "suspended" }])(
    "come without the reason and the end date for %j",
    async (input) => {
      const json = JSON.stringify(await list(input));

      expect(json).toContain("Bob");
      expect(json).not.toContain("spam-reason");
      expect(json).not.toContain("2026-06-16");
      expect(json).not.toContain("banReason");
      expect(json).not.toContain("banExpires");
      expect(json).not.toContain('"banned"');
    },
  );
});

it("splits a page between 60 active and 5 suspended members sorted by status", async () => {
  await addMembers(acme, [
    ...Array.from({ length: 5 }, (_, index) => ({
      name: `Suspended ${padded(index + 1)}`,
      joinedAt: minute(100 + index),
      banned: true,
    })),
    ...Array.from({ length: 60 }, (_, index) => ({
      name: `Active ${padded(index + 1)}`,
      joinedAt: minute(index),
    })),
  ]);

  const { members } = await list({ sortBy: "status", page: "2" });

  expect(members).toMatchObject({ totalItems: 65, totalPages: 2 });
  expect(members.items.map((member) => member.name)).toEqual([
    "Active 010",
    "Active 009",
    "Active 008",
    "Active 007",
    "Active 006",
    "Active 005",
    "Active 004",
    "Active 003",
    "Active 002",
    "Active 001",
    "Suspended 005",
    "Suspended 004",
    "Suspended 003",
    "Suspended 002",
    "Suspended 001",
  ]);
});

describe("invitations next to the members list", () => {
  beforeEach(async () => {
    await addMembers(
      acme,
      Array.from({ length: 30 }, (_, index) => ({
        name: `Member ${padded(index + 1)}`,
        role: index === 0 ? "owner" : "member",
        joinedAt: minute(index),
      })),
    );
    await invite(acme, "middle@new.test", "2026-05-02T00:00:00.000Z");
    await invite(acme, "newest@new.test", "2026-05-03T00:00:00.000Z");
    await invite(acme, "oldest@new.test", "2026-05-01T00:00:00.000Z");
    await invite(
      acme,
      "accepted@new.test",
      "2026-05-04T00:00:00.000Z",
      "accepted",
    );
    await invite(
      acme,
      "canceled@new.test",
      "2026-05-05T00:00:00.000Z",
      "canceled",
    );
    await invite(beta, "beta@new.test", "2026-05-06T00:00:00.000Z");
  });

  it.each([
    ["on the first page", {}, 30],
    ["on the next page", { page: "2", pageSize: "25" }, 30],
    ["with a search that finds nobody", { search: "nobody-here" }, 0],
    ["with the suspended filter", { status: "suspended" }, 0],
    ["in the status order", { sortBy: "status" }, 30],
  ])(
    "are all the pending ones of the organization, newest first, %s",
    async (_name, input, totalItems) => {
      const { members, invitations } = await list(input);

      expect(members.totalItems).toBe(totalItems);
      expect(invitations.map((invitation) => invitation.email)).toEqual([
        "newest@new.test",
        "middle@new.test",
        "oldest@new.test",
      ]);
      expect(invitations[0]).toMatchObject({
        role: "member",
        status: "pending",
        expiresAt: "2026-06-16T12:00:00.000Z",
      });
    },
  );

  it("carry the ids that cancel and resend need", async () => {
    await prisma.invitation.updateMany({
      where: { organizationId: acme.id, email: "newest@new.test" },
      data: { id: "11111111-1111-4111-8111-111111111111" },
    });
    await prisma.invitation.updateMany({
      where: { organizationId: acme.id, email: "middle@new.test" },
      data: { id: "22222222-2222-4222-8222-222222222222" },
    });
    await prisma.invitation.updateMany({
      where: { organizationId: acme.id, email: "oldest@new.test" },
      data: { id: "33333333-3333-4333-8333-333333333333" },
    });

    const { invitations } = await list();

    expect(invitations.map(({ id, email }) => [id, email])).toEqual([
      ["11111111-1111-4111-8111-111111111111", "newest@new.test"],
      ["22222222-2222-4222-8222-222222222222", "middle@new.test"],
      ["33333333-3333-4333-8333-333333333333", "oldest@new.test"],
    ]);
  });

  it("are all marked as pending", async () => {
    const { invitations } = await list();

    expect(invitations.map((invitation) => invitation.status)).toEqual([
      "pending",
      "pending",
      "pending",
    ]);
  });

  it("are not given to a plain member, who still sees the people", async () => {
    signIn(userIdOf(2), acme);

    const { members, invitations, inviteRoles } = await list();

    expect(members.totalItems).toBe(30);
    expect(inviteRoles).toEqual([]);
    expect(invitations).toEqual([]);
  });

  it("are given to an admin", async () => {
    await prisma.member.updateMany({
      where: { organizationId: acme.id, userId: userIdOf(2) },
      data: { role: "admin" },
    });
    signIn(userIdOf(2), acme);

    expect((await list()).invitations).toHaveLength(3);
  });

  it("are not cut to the size of a page", async () => {
    await prisma.invitation.createMany({
      data: Array.from({ length: 60 }, (_, index) => ({
        organizationId: acme.id,
        inviterId: userIdOf(1),
        email: `guest-${index}@new.test`,
        role: "member",
        expiresAt: TOMORROW,
      })),
    });

    const { invitations } = await list({ pageSize: "25" });

    expect(invitations).toHaveLength(63);
  });
});

describe("two organizations", () => {
  const ACME_IDS = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000003",
  ];

  beforeEach(async () => {
    await addMembers(acme, [
      {
        name: "Jan 001",
        email: "one@acme.test",
        role: "owner",
        joinedAt: minute(1),
      },
      {
        name: "Jan 002",
        email: "two@acme.test",
        joinedAt: minute(2),
        banned: true,
      },
      { name: "Jan 003", email: "three@acme.test", joinedAt: minute(3) },
    ]);
    await addMembers(
      beta,
      Array.from({ length: 60 }, (_, index) => ({
        name: `Jan ${padded(index + 1)}`,
        email: `person-${index + 1}@beta.test`,
        joinedAt: minute(index),
        banned: index % 2 === 0,
      })),
    );
  });

  it.each([
    {},
    { search: "Jan" },
    { search: "test" },
    { sortBy: "name" },
    { sortBy: "email" },
    { sortBy: "role" },
    { sortBy: "status" },
    { sortBy: "joinedAt" },
    { sortBy: "name", sortDir: "desc" },
    { sortBy: "email", sortDir: "desc" },
    { sortBy: "role", sortDir: "desc" },
    { sortBy: "status", sortDir: "desc" },
    { sortBy: "joinedAt", sortDir: "desc" },
    { search: "Jan", sortBy: "status" },
    { page: "2" },
    { page: "2", sortBy: "status" },
  ])(
    "count and list only the 3 members of the active one for %j",
    async (input) => {
      const { organizationName, members } = await list(input);

      expect(organizationName).toBe("Acme");
      expect(members).toMatchObject({
        totalItems: 3,
        totalPages: 1,
        currentPage: 1,
      });
      expect(members.items.map((member) => member.memberId).toSorted()).toEqual(
        ACME_IDS,
      );
    },
  );

  it.each([
    { status: "suspended" },
    { status: "suspended", sortBy: "status" },
    { status: "suspended", sortBy: "status", sortDir: "desc" },
    { status: "suspended", search: "Jan" },
    { search: "Jan 002" },
    { search: "Jan 002", sortBy: "status" },
  ])(
    "give only the matching member of the active one for %j",
    async (input) => {
      const { members } = await list(input);

      expect(members.items.map((member) => member.email)).toEqual([
        "two@acme.test",
      ]);
      expect(members.totalItems).toBe(1);
    },
  );

  it.each([
    { search: "beta.test" },
    { search: "Jan 030" },
    { search: "beta.test", sortBy: "status" },
    { search: "beta.test", status: "suspended" },
  ])("give nobody when only the other one matches %j", async (input) => {
    const { members } = await list(input);

    expect(members).toEqual({
      items: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
      pageSize: 50,
    });
  });

  it("ignore an organization named in the input", async () => {
    const { organizationName, members } = await list({
      organizationId: beta.id,
    });

    expect(organizationName).toBe("Acme");
    expect(members.totalItems).toBe(3);
  });

  it.each([
    {},
    { sortBy: "role" },
    { sortBy: "status" },
    { search: "three@acme.test" },
  ])(
    "give a person in both once, with the role and the join date of the active one, for %j",
    async (input) => {
      await prisma.member.create({
        data: {
          organizationId: beta.id,
          userId: userIdOf(3),
          role: "admin",
          createdAt: new Date("2024-01-01T00:00:00.000Z"),
        },
      });

      const { members } = await list(input);

      expect(
        members.items.filter((member) => member.userId === userIdOf(3)),
      ).toEqual([
        expect.objectContaining({
          memberId: "00000000-0000-4000-8000-000000000003",
          role: "member",
          joinedAt: "2026-01-01T00:03:00.000Z",
        }),
      ]);
    },
  );

  it("never show a pending invitation of the other one", async () => {
    await invite(beta, "guest@beta.test", "2026-05-01T00:00:00.000Z");

    expect((await list()).invitations).toEqual([]);
    expect((await list({ search: "guest" })).invitations).toEqual([]);
  });

  it("show the entered one to a superadmin in service mode, who is not on the list", async () => {
    const support = await createUser({
      email: "support@gatojs.test",
      role: "superadmin",
    });
    await invite(beta, "guest@beta.test", "2026-05-01T00:00:00.000Z");
    signIn(support.id, beta, "superadmin");

    const data = await list({ search: "Jan 00", sortBy: "name" });

    expect(data).toMatchObject({
      organizationName: "Beta",
      currentUserId: support.id,
      currentRole: "owner",
      inviteRoles: ["admin", "member"],
    });
    expect(data.members.totalItems).toBe(9);
    expect(data.members.items[0]).toMatchObject({
      name: "Jan 001",
      email: "person-1@beta.test",
      assignableRoles: ["admin", "member"],
    });
    expect(data.invitations.map((invitation) => invitation.email)).toEqual([
      "guest@beta.test",
    ]);
  });

  it("refuse a user whose active organization is not their own", async () => {
    signIn(userIdOf(1), beta);

    await expect(list()).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("refuse a user without an active organization", async () => {
    signIn(userIdOf(1), null);

    await expect(list()).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("send a visitor without a session to the sign-in page", async () => {
    currentSession.value = null;

    await expect(list()).rejects.toThrow("NEXT_REDIRECT");
  });

  it.each([
    ["no condition", { search: undefined, status: undefined }, ACME_IDS],
    [
      "a search",
      { search: "Jan 002", status: undefined },
      ["00000000-0000-4000-8000-000000000002"],
    ],
    [
      "the suspended status",
      { search: undefined, status: "suspended" as const },
      ["00000000-0000-4000-8000-000000000002"],
    ],
    [
      "a search of the other one with the status",
      { search: "beta.test", status: "suspended" as const },
      [],
    ],
  ])(
    "are kept apart by memberListWhere alone with %s",
    async (_name, conditions, ids) => {
      const members = await prisma.member.findMany({
        where: memberListWhere(acme.id, conditions, NOW),
        orderBy: { id: "asc" },
        select: { id: true },
      });

      expect(members.map((member) => member.id)).toEqual(ids);
    },
  );
});
