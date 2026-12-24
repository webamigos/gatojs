import { beforeEach, describe, expect, it, vi } from "vitest";

const { database, mockGetAdminUserOrNull, mockGetOrgContext } = vi.hoisted(
  () => ({
    database: {
      user: { findMany: vi.fn(), count: vi.fn() },
      member: { findMany: vi.fn(), count: vi.fn() },
    },
    mockGetAdminUserOrNull: vi.fn(),
    mockGetOrgContext: vi.fn(),
  }),
);

vi.mock("@/shared/lib/prisma", () => ({ prisma: database }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import * as userAccountQueries from "../user-account-queries";

const { listUserAccountsQuery } = userAccountQueries;

const JAN = {
  id: "u1",
  name: "Jan Kowalski",
  email: "jan@acme.test",
  role: "admin",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  banned: false,
  banReason: null,
  banExpires: null,
  twoFactorEnabled: false,
  members: [],
};

const EVERY_ORDER = [
  ["the default order", {}],
  ["the status order", { sortBy: "status" }],
  ["the organization role order", { sortBy: "organizationRole" }],
] as const;

function expectNoDatabaseRead(): void {
  expect(database.user.findMany).not.toHaveBeenCalled();
  expect(database.user.count).not.toHaveBeenCalled();
  expect(database.member.findMany).not.toHaveBeenCalled();
  expect(database.member.count).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  database.user.findMany.mockResolvedValue([]);
  database.user.count.mockResolvedValue(0);
  database.member.findMany.mockResolvedValue([]);
  database.member.count.mockResolvedValue(0);
  mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
  mockGetOrgContext.mockResolvedValue({
    userId: "admin-1",
    userRole: "admin",
    orgRole: "owner",
    organizationId: "org-a",
  });
});

describe.each(EVERY_ORDER)("listUserAccountsQuery in %s", (_name, input) => {
  it("does not exist for an owner of the organization who is not a global admin", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({
      userRole: "user",
      orgRole: "owner",
      organizationId: "org-a",
    });

    await expect(listUserAccountsQuery(input)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expectNoDatabaseRead();
  });

  it("does not exist when only the admin check passes", async () => {
    mockGetOrgContext.mockResolvedValue({
      userRole: "user",
      orgRole: "owner",
      organizationId: "org-a",
    });

    await expect(listUserAccountsQuery(input)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expectNoDatabaseRead();
  });

  it("does not exist when only the role of the context passes", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    await expect(listUserAccountsQuery(input)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expectNoDatabaseRead();
  });

  it("refuses an admin without an active organization before any read", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("NO_ORGANIZATION"));

    await expect(listUserAccountsQuery(input)).rejects.toThrow(
      "NO_ORGANIZATION",
    );
    expectNoDatabaseRead();
  });

  it("sends a visitor without a session to the sign-in page before any read", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("NEXT_REDIRECT"));
    mockGetAdminUserOrNull.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(listUserAccountsQuery(input)).rejects.toThrow("NEXT_REDIRECT");
    expectNoDatabaseRead();
  });

  it("fails instead of showing an empty list when the count fails", async () => {
    database.user.count.mockRejectedValue(new Error("DATABASE_DOWN"));
    database.member.count.mockRejectedValue(new Error("DATABASE_DOWN"));

    await expect(listUserAccountsQuery(input)).rejects.toThrow("DATABASE_DOWN");
  });

  it("fails instead of showing an empty list when the rows cannot be read", async () => {
    database.user.count.mockResolvedValue(1);
    database.member.count.mockResolvedValue(1);
    database.user.findMany.mockRejectedValue(new Error("DATABASE_DOWN"));
    database.member.findMany.mockRejectedValue(new Error("DATABASE_DOWN"));

    await expect(listUserAccountsQuery(input)).rejects.toThrow("DATABASE_DOWN");
  });

  it.each(["admin", "superadmin"])(
    "gives a global %s an empty page when nobody is found",
    async (userRole) => {
      mockGetOrgContext.mockResolvedValue({
        userRole,
        orgRole: "member",
        organizationId: "org-a",
      });

      await expect(listUserAccountsQuery(input)).resolves.toEqual({
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 50,
      });
    },
  );
});

describe("listUserAccountsQuery: one row", () => {
  it.each([
    [
      "a ban without an end keeps its reason",
      { banned: true, banReason: "spam", banExpires: null },
      { suspended: true, banReason: "spam", banExpires: null },
    ],
    [
      "a ban with an end ahead keeps its reason and date",
      {
        banned: true,
        banReason: "later",
        banExpires: new Date("2999-01-01T00:00:00.000Z"),
      },
      {
        suspended: true,
        banReason: "later",
        banExpires: new Date("2999-01-01T00:00:00.000Z"),
      },
    ],
    [
      "an ended ban has no reason and no date",
      {
        banned: true,
        banReason: "old",
        banExpires: new Date("2020-01-01T00:00:00.000Z"),
      },
      { suspended: false, banReason: null, banExpires: null },
    ],
    [
      "a reason left on an account that is not banned is not shown",
      { banned: false, banReason: "left", banExpires: null },
      { suspended: false, banReason: null, banExpires: null },
    ],
    [
      "a reason left on an account whose flag was never set is not shown",
      { banned: null, banReason: "left", banExpires: null },
      { suspended: false, banReason: null, banExpires: null },
    ],
    [
      "an unknown role counts as a user",
      { role: "weird" },
      { role: "user", suspended: false },
    ],
    [
      "a two-factor flag that is on",
      { twoFactorEnabled: true },
      { twoFactorEnabled: true },
    ],
    [
      "a two-factor flag that is off",
      { twoFactorEnabled: false },
      { twoFactorEnabled: false },
    ],
    [
      "a two-factor flag that was never set",
      { twoFactorEnabled: null },
      { twoFactorEnabled: false },
    ],
  ])("%s", async (_label, stored, listed) => {
    database.user.count.mockResolvedValue(1);
    database.user.findMany.mockResolvedValue([{ ...JAN, ...stored }]);

    const { items } = await listUserAccountsQuery({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject(listed);
  });
});

describe("user account queries", () => {
  it("have no query that returns all accounts at once", () => {
    expect(userAccountQueries).not.toHaveProperty("getUserAccountsQuery");
  });
});
