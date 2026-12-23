import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePrisma, type FakePrisma } from "@/test/fake-prisma";

const { db, mockGetAdminUserOrNull, mockNotFound, mockGetOrgContext } =
  vi.hoisted(() => ({
    db: { current: null as unknown as FakePrisma },
    mockGetAdminUserOrNull: vi.fn(),
    mockGetOrgContext: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
  }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, property) =>
        (db.current as unknown as Record<string | symbol, unknown>)[property],
    },
  ),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("next/navigation", () => ({ notFound: () => mockNotFound() }));

import { getUserAccountsQuery } from "../user-account-queries";

const ROW = {
  id: "u1",
  name: "Jan Kowalski",
  email: "jan@firma.pl",
  role: "admin",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  banned: false,
  banReason: null,
  banExpires: null,
  twoFactorEnabled: false,
};

function seed(users: Record<string, unknown>[]): void {
  db.current = createFakePrisma({
    users,
    organizations: [],
    members: [],
    sessions: [],
  }).prisma;
}

function expectNoDatabaseRead(): void {
  expect(db.current.user.findMany).not.toHaveBeenCalled();
  expect(db.current.member.findMany).not.toHaveBeenCalled();
}

describe("getUserAccountsQuery", () => {
  beforeEach(() => {
    seed([]);
    mockGetOrgContext.mockReset();
    mockGetOrgContext.mockResolvedValue({
      userRole: "admin",
      organizationId: "org-a",
    });
  });

  it("zwraca użytkowników od najnowszych dla admina", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([
      ROW,
      {
        ...ROW,
        id: "u2",
        email: "anna@firma.pl",
        createdAt: new Date("2026-02-01T00:00:00Z"),
      },
    ]);

    const result = await getUserAccountsQuery();

    expect(result).toEqual([
      {
        id: "u2",
        name: "Jan Kowalski",
        email: "anna@firma.pl",
        role: "admin",
        emailVerified: true,
        createdAt: new Date("2026-02-01T00:00:00Z"),
        suspended: false,
        banReason: null,
        banExpires: null,
        organizationRole: null,
        twoFactorEnabled: false,
      },
      {
        id: "u1",
        name: "Jan Kowalski",
        email: "jan@firma.pl",
        role: "admin",
        emailVerified: true,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        suspended: false,
        banReason: null,
        banExpires: null,
        organizationRole: null,
        twoFactorEnabled: false,
      },
    ]);
  });

  it("nieznana rola z bazy jest zawężana do user", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([{ ...ROW, role: "weird" }]);

    const result = await getUserAccountsQuery();

    expect(result[0]?.role).toBe("user");
  });

  it("non-admin → notFound i brak zapytania do bazy", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoDatabaseRead();
  });

  it("indefinite ban is suspended and keeps the reason", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([{ ...ROW, banned: true, banReason: "spam", banExpires: null }]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(true);
    expect(row?.banReason).toBe("spam");
    expect(row?.banExpires).toBeNull();
  });

  it("ban expiring in the future is suspended and keeps reason and date", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([
      {
        ...ROW,
        banned: true,
        banReason: "later",
        banExpires: new Date("2999-01-01T00:00:00Z"),
      },
    ]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(true);
    expect(row?.banReason).toBe("later");
    expect(row?.banExpires).toEqual(new Date("2999-01-01T00:00:00Z"));
  });

  it("expired ban is not suspended and reason and date are null", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([
      {
        ...ROW,
        banned: true,
        banReason: "old",
        banExpires: new Date("2020-01-01T00:00:00Z"),
      },
    ]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(false);
    expect(row?.banReason).toBeNull();
    expect(row?.banExpires).toBeNull();
  });

  it("not banned with a leftover reason is not suspended and reason is null", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([{ ...ROW, banned: false, banReason: "x", banExpires: null }]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(false);
    expect(row?.banReason).toBeNull();
  });

  it("null banned flag is not suspended", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    seed([{ ...ROW, banned: null, banReason: "x", banExpires: null }]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(false);
    expect(row?.banReason).toBeNull();
  });

  it("stale cached admin with context role user → notFound before the query", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockGetOrgContext.mockResolvedValue({ userRole: "user" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoDatabaseRead();
  });

  it("context role user and no admin → notFound before the query", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({ userRole: "user" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoDatabaseRead();
  });

  it("admin check passing but context admin missing → notFound", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({ userRole: "admin" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoDatabaseRead();
  });

  it.each([
    [true, true],
    [false, false],
    [null, false],
  ])(
    "a stored two-factor flag of %s is listed as %s",
    async (stored, listed) => {
      mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
      seed([{ ...ROW, twoFactorEnabled: stored }]);

      const [row] = await getUserAccountsQuery();

      expect(row?.twoFactorEnabled).toBe(listed);
    },
  );

  it("superadmin context role is allowed", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "s1" });
    mockGetOrgContext.mockResolvedValue({ userRole: "superadmin" });
    seed([ROW]);

    await expect(getUserAccountsQuery()).resolves.toHaveLength(1);
  });
});
