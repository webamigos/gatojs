import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { listAccountAuditLogsQuery } from "../account-audit-log-queries";
import { listAuditLogsQuery } from "../audit-log-queries";

const ROLE_ROW_ID = "01a27925-0900-7000-8000-00000000000b";
const PROFILE_ROW_ID = "01a27925-0900-7000-8000-00000000000a";
const UNKNOWN_USER_ID = "01a27925-0900-7000-8000-0000000000ff";

type Ids = { id: string };

let admin: Ids;
let superadmin: Ids;
let owner: Ids;
let ann: Ids;
let bob: Ids;
let orgA: Ids;
let orgB: Ids;

async function signInAs(user: Ids, role: string, organization: Ids | null) {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization?.id ?? null,
  });
  currentSession.value = {
    user: { id: user.id, role },
    session: {
      id: session.id,
      activeOrganizationId: organization?.id ?? null,
    },
  };
}

async function seed(data: Prisma.AccountAuditLogUncheckedCreateInput) {
  await prisma.accountAuditLog.create({ data });
}

async function seedTwoRows() {
  await seed({
    id: PROFILE_ROW_ID,
    subjectUserId: ann.id,
    actorUserId: ann.id,
    action: "account.profile_updated",
    newData: { fields: ["name"] },
    createdAt: new Date("2026-12-17T10:00:00.000Z"),
  });
  await seed({
    id: ROLE_ROW_ID,
    subjectUserId: bob.id,
    actorUserId: admin.id,
    action: "user.role_changed",
    oldData: { role: "user" },
    newData: { role: "admin" },
    channel: "API",
    createdAt: new Date("2026-12-17T11:00:00.000Z"),
  });
}

async function seedSequence(count: number, sameTime = false) {
  await prisma.accountAuditLog.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      subjectUserId: ann.id,
      actorUserId: ann.id,
      action: `step.${String(index).padStart(2, "0")}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, sameTime ? 0 : index)),
    })),
  });
}

async function list(input: unknown, timeZone = "Europe/Warsaw") {
  const result = await listAccountAuditLogsQuery(input, timeZone);
  if (result === null) {
    throw new Error("expected a page of account rows, got null");
  }
  return result;
}

beforeAll(() => {
  vi.stubEnv("TZ", "UTC");
});

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  admin = await createUser({ email: "root@a.example", role: "admin" });
  superadmin = await createUser({
    email: "support@service.example",
    role: "superadmin",
  });
  owner = await createUser({ email: "owner@a.example" });
  ann = await createUser({ email: "ann@a.example" });
  bob = await createUser({ email: "bob@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: admin.id, role: "member" },
    ],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("listAccountAuditLogsQuery on a real database", () => {
  it("gives a global admin every account row, the newest first", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    await expect(
      listAccountAuditLogsQuery({}, "Europe/Warsaw"),
    ).resolves.toEqual({
      items: [
        {
          id: ROLE_ROW_ID,
          createdAt: new Date("2026-12-17T11:00:00.000Z"),
          action: "user.role_changed",
          subject: { id: bob.id, name: "bob" },
          actor: { id: admin.id, name: "root" },
          impersonator: null,
          oldData: { role: "user" },
          newData: { role: "admin" },
          channel: "API",
        },
        {
          id: PROFILE_ROW_ID,
          createdAt: new Date("2026-12-17T10:00:00.000Z"),
          action: "account.profile_updated",
          subject: { id: ann.id, name: "ann" },
          actor: { id: ann.id, name: "ann" },
          impersonator: null,
          oldData: null,
          newData: { fields: ["name"] },
          channel: "WEB",
        },
      ],
      totalItems: 2,
      totalPages: 1,
      currentPage: 1,
      pageSize: 25,
    });
  });

  it("gives a superadmin in service mode in another organization the same rows", async () => {
    await seedTwoRows();
    await signInAs(superadmin, "superadmin", orgB);

    const result = await list({});

    expect(result.items.map((row) => row.action)).toEqual([
      "user.role_changed",
      "account.profile_updated",
    ]);
    expect(result.totalItems).toBe(2);
  });

  it("gives an organization owner null and reads no account row", async () => {
    await seedTwoRows();
    await signInAs(owner, "user", orgA);
    const findMany = vi.spyOn(prisma.accountAuditLog, "findMany");
    const count = vi.spyOn(prisma.accountAuditLog, "count");

    await expect(
      listAccountAuditLogsQuery({}, "Europe/Warsaw"),
    ).resolves.toBeNull();

    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    findMany.mockRestore();
    count.mockRestore();
  });

  it("redirects to /sign-in without a session", async () => {
    await seedTwoRows();

    await expect(
      listAccountAuditLogsQuery({}, "Europe/Warsaw"),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("keeps account rows and organization rows apart", async () => {
    await seed({ subjectUserId: ann.id, action: "account.profile_updated" });
    await prisma.auditLog.create({
      data: {
        organizationId: orgA.id,
        userId: owner.id,
        action: "member.invited",
        entityType: "member",
      },
    });
    await signInAs(admin, "admin", orgA);

    const accounts = await list({});
    const organization = await listAuditLogsQuery({ tab: "accounts" });

    expect(accounts.items.map((row) => row.action)).toEqual([
      "account.profile_updated",
    ]);
    expect(organization.items.map((row) => row.action)).toEqual([
      "member.invited",
    ]);
  });
});

describe("listAccountAuditLogsQuery people", () => {
  it("names the impersonator next to the subject and the actor", async () => {
    await prisma.user.update({
      where: { id: superadmin.id },
      data: { name: "Support Admin" },
    });
    await seed({
      subjectUserId: ann.id,
      actorUserId: ann.id,
      impersonatedBy: superadmin.id,
      action: "account.profile_updated",
    });
    await signInAs(admin, "admin", orgA);

    const result = await list({});

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      subject: { id: ann.id, name: "ann" },
      actor: { id: ann.id, name: "ann" },
      impersonator: { id: superadmin.id, name: "Support Admin" },
    });
  });

  it("keeps the stored id of an impersonator whose account is gone", async () => {
    await seed({
      subjectUserId: ann.id,
      actorUserId: ann.id,
      impersonatedBy: UNKNOWN_USER_ID,
      action: "account.profile_updated",
    });
    await signInAs(admin, "admin", orgA);

    const result = await list({});

    expect(result.items[0]).toMatchObject({
      action: "account.profile_updated",
      actor: { id: ann.id, name: "ann" },
      impersonator: { id: UNKNOWN_USER_ID, name: null },
    });
  });

  it("returns the removal row without a subject and with the removed id", async () => {
    const removedId = ann.id;
    await prisma.user.delete({ where: { id: removedId } });
    await seed({
      subjectUserId: null,
      actorUserId: admin.id,
      action: "user.removed",
      newData: { userId: removedId },
    });
    await signInAs(admin, "admin", orgA);

    const result = await list({});

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      action: "user.removed",
      subject: null,
      actor: { id: admin.id, name: "root" },
      newData: { userId: removedId },
    });
  });

  it("returns a row whose actor was removed with a null actor", async () => {
    await seed({
      subjectUserId: ann.id,
      actorUserId: bob.id,
      action: "user.suspended",
    });
    await prisma.user.delete({ where: { id: bob.id } });
    await signInAs(admin, "admin", orgA);

    const result = await list({});

    expect(result.items[0]).toMatchObject({
      subject: { id: ann.id, name: "ann" },
      actor: null,
    });
  });
});

describe("listAccountAuditLogsQuery filters", () => {
  it("filters by action", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({ action: "user.role_changed" });

    expect(result.items.map((row) => row.id)).toEqual([ROLE_ROW_ID]);
    expect(result.totalItems).toBe(1);
  });

  it("filters by the subject, not by the actor", async () => {
    await seedTwoRows();
    await seed({
      subjectUserId: bob.id,
      actorUserId: ann.id,
      action: "user.suspended",
    });
    await signInAs(admin, "admin", orgA);

    const result = await list({ subjectUserId: ann.id });

    expect(result.items.map((row) => row.id)).toEqual([PROFILE_ROW_ID]);
    expect(result.totalItems).toBe(1);
  });

  it("combines the filters", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({
      action: "user.role_changed",
      subjectUserId: ann.id,
    });

    expect(result.items).toEqual([]);
    expect(result.totalItems).toBe(0);
  });

  it("ignores a malformed subject id and gives page 1 unfiltered", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({ subjectUserId: "not-a-uuid" });

    expect(result.currentPage).toBe(1);
    expect(result.totalItems).toBe(2);
    expect(result.items.map((row) => row.id)).toEqual([
      ROLE_ROW_ID,
      PROFILE_ROW_ID,
    ]);
  });

  it("includes both ends of the from and to days", async () => {
    await seed({
      action: "before",
      createdAt: new Date("2026-10-28T22:59:59.999Z"),
    });
    await seed({
      action: "start",
      createdAt: new Date("2026-10-28T23:00:00.000Z"),
    });
    await seed({
      action: "end",
      createdAt: new Date("2026-10-29T22:59:59.999Z"),
    });
    await seed({
      action: "after",
      createdAt: new Date("2026-10-29T23:00:00.000Z"),
    });
    await signInAs(admin, "admin", orgA);

    const result = await list({ from: "2026-10-29", to: "2026-10-29" });

    expect(result.items.map((row) => row.action)).toEqual(["end", "start"]);
    expect(result.totalItems).toBe(2);
  });

  it("finds a row under the day the organization's timezone shows, not the server's", async () => {
    await seed({
      action: "user.removed",
      createdAt: new Date("2026-12-17T23:30:00.000Z"),
    });
    await signInAs(admin, "admin", orgA);

    const shownDay = await list({ from: "2026-12-18", to: "2026-12-18" });
    const dayBefore = await list({ from: "2026-12-17", to: "2026-12-17" });

    expect(shownDay.items.map((row) => row.action)).toEqual(["user.removed"]);
    expect(shownDay.totalItems).toBe(1);
    expect(dayBefore.items).toEqual([]);
    expect(dayBefore.totalItems).toBe(0);
  });

  it("takes the timezone from the argument, not from the active organization", async () => {
    await prisma.organization.update({
      where: { id: orgA.id },
      data: { timezone: "Asia/Tokyo" },
    });
    await seed({
      action: "user.removed",
      createdAt: new Date("2026-12-17T16:00:00.000Z"),
    });
    await signInAs(admin, "admin", orgA);

    const inWarsaw = await list({ from: "2026-12-17", to: "2026-12-17" });
    const inTokyo = await list(
      { from: "2026-12-17", to: "2026-12-17" },
      "Asia/Tokyo",
    );

    expect(inWarsaw.totalItems).toBe(1);
    expect(inTokyo.totalItems).toBe(0);
  });

  it.each([
    [
      "the 23-hour day",
      "Europe/Warsaw",
      "2026-03-29",
      "2026-03-28T22:59:59.999Z",
      "2026-03-28T23:00:00.000Z",
      "2026-03-29T21:59:59.999Z",
      "2026-03-29T22:00:00.000Z",
    ],
    [
      "the 25-hour day",
      "Europe/Warsaw",
      "2026-10-25",
      "2026-10-24T21:59:59.999Z",
      "2026-10-24T22:00:00.000Z",
      "2026-10-25T22:59:59.999Z",
      "2026-10-25T23:00:00.000Z",
    ],
    [
      "a day west of UTC",
      "America/Los_Angeles",
      "2026-12-17",
      "2026-12-17T07:59:59.999Z",
      "2026-12-17T08:00:00.000Z",
      "2026-12-18T07:59:59.999Z",
      "2026-12-18T08:00:00.000Z",
    ],
  ])(
    "covers %s in %s (%s) and nothing around it",
    async (_name, timeZone, day, before, start, end, after) => {
      await seed({ action: "before", createdAt: new Date(before) });
      await seed({ action: "start", createdAt: new Date(start) });
      await seed({ action: "end", createdAt: new Date(end) });
      await seed({ action: "after", createdAt: new Date(after) });
      await signInAs(admin, "admin", orgA);

      const result = await list({ from: day, to: day }, timeZone);

      expect(result.items.map((row) => row.action)).toEqual(["end", "start"]);
      expect(result.totalItems).toBe(2);
    },
  );

  it.each([
    [{ from: "2026-12-18" }, ["user.role_changed"]],
    [{ to: "2026-12-17" }, ["account.profile_updated"]],
  ])("%j alone leaves the other side open", async (input, expected) => {
    await seed({
      action: "account.profile_updated",
      createdAt: new Date("2026-12-17T22:59:59.999Z"),
    });
    await seed({
      action: "user.role_changed",
      createdAt: new Date("2026-12-17T23:00:00.000Z"),
    });
    await signInAs(admin, "admin", orgA);

    const result = await list(input);

    expect(result.items.map((row) => row.action)).toEqual(expected);
  });

  it("gives an empty list when from is later than to", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({ from: "2026-12-18", to: "2026-12-17" });

    expect(result.items).toEqual([]);
    expect(result.totalItems).toBe(0);
  });

  it("accepts the last day of the year 9999", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({ to: "9999-12-31" }, "America/Los_Angeles");

    expect(result.totalItems).toBe(2);
  });
});

describe("listAccountAuditLogsQuery pagination", () => {
  it("cuts 12 rows into pages of 10", async () => {
    await seedSequence(12);
    await signInAs(admin, "admin", orgA);

    const first = await list({ pageSize: "10" });
    const second = await list({ pageSize: "10", page: "2" });

    expect(first.items.map((row) => row.action)).toEqual([
      "step.11",
      "step.10",
      "step.09",
      "step.08",
      "step.07",
      "step.06",
      "step.05",
      "step.04",
      "step.03",
      "step.02",
    ]);
    expect(first).toMatchObject({
      totalItems: 12,
      totalPages: 2,
      currentPage: 1,
      pageSize: 10,
    });
    expect(second.items.map((row) => row.action)).toEqual([
      "step.01",
      "step.00",
    ]);
    expect(second).toMatchObject({
      totalItems: 12,
      totalPages: 2,
      currentPage: 2,
      pageSize: 10,
    });
  });

  it("neither repeats nor loses a row when all rows share one time", async () => {
    await seedSequence(12, true);
    await signInAs(admin, "admin", orgA);

    const first = await list({ pageSize: "10" });
    const second = await list({ pageSize: "10", page: "2" });

    const ids = [...first.items, ...second.items].map((row) => row.id);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
  });

  it("orders rows that share one time by id ascending across two pages", async () => {
    const insertedIds = [
      "01a27925-0900-7000-8000-000000000007",
      "01a27925-0900-7000-8000-000000000002",
      "01a27925-0900-7000-8000-00000000000c",
      "01a27925-0900-7000-8000-000000000005",
      "01a27925-0900-7000-8000-00000000000a",
      "01a27925-0900-7000-8000-000000000001",
      "01a27925-0900-7000-8000-000000000009",
      "01a27925-0900-7000-8000-000000000004",
      "01a27925-0900-7000-8000-00000000000b",
      "01a27925-0900-7000-8000-000000000003",
      "01a27925-0900-7000-8000-000000000008",
      "01a27925-0900-7000-8000-000000000006",
    ];
    for (const id of insertedIds) {
      await seed({
        id,
        subjectUserId: ann.id,
        action: "account.profile_updated",
        createdAt: new Date("2026-12-17T10:00:00.000Z"),
      });
    }
    await signInAs(admin, "admin", orgA);

    const first = await list({ pageSize: "10" });
    const second = await list({ pageSize: "10", page: "2" });

    expect(first.items.map((row) => row.id)).toEqual([
      "01a27925-0900-7000-8000-000000000001",
      "01a27925-0900-7000-8000-000000000002",
      "01a27925-0900-7000-8000-000000000003",
      "01a27925-0900-7000-8000-000000000004",
      "01a27925-0900-7000-8000-000000000005",
      "01a27925-0900-7000-8000-000000000006",
      "01a27925-0900-7000-8000-000000000007",
      "01a27925-0900-7000-8000-000000000008",
      "01a27925-0900-7000-8000-000000000009",
      "01a27925-0900-7000-8000-00000000000a",
    ]);
    expect(second.items.map((row) => row.id)).toEqual([
      "01a27925-0900-7000-8000-00000000000b",
      "01a27925-0900-7000-8000-00000000000c",
    ]);
  });

  it("gives an empty page past the end", async () => {
    await seedTwoRows();
    await signInAs(admin, "admin", orgA);

    const result = await list({ page: "9" });

    expect(result.items).toEqual([]);
    expect(result.totalItems).toBe(2);
    expect(result.currentPage).toBe(9);
  });
});
