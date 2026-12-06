import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFindMany,
  mockGetAdminUserOrNull,
  mockNotFound,
  mockGetOrgContext,
} = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockGetAdminUserOrNull: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { user: { findMany: (args: unknown) => mockFindMany(args) } },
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
};

describe("getUserAccountsQuery", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
    mockGetOrgContext.mockReset();
    mockGetOrgContext.mockResolvedValue({ userRole: "admin" });
  });

  it("zwraca użytkowników od najnowszych dla admina", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockFindMany.mockResolvedValue([ROW]);

    const result = await getUserAccountsQuery();

    expect(mockFindMany).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
        banned: true,
        banReason: true,
        banExpires: true,
      },
    });
    expect(result).toEqual([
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
      },
    ]);
  });

  it("nieznana rola z bazy jest zawężana do user", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockFindMany.mockResolvedValue([{ ...ROW, role: "weird" }]);

    const result = await getUserAccountsQuery();

    expect(result[0]?.role).toBe("user");
  });

  it("non-admin → notFound i brak zapytania do bazy", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("indefinite ban is suspended and keeps the reason", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockFindMany.mockResolvedValue([
      { ...ROW, banned: true, banReason: "spam", banExpires: null },
    ]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(true);
    expect(row?.banReason).toBe("spam");
    expect(row?.banExpires).toBeNull();
  });

  it("ban expiring in the future is suspended and keeps reason and date", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockFindMany.mockResolvedValue([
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
    mockFindMany.mockResolvedValue([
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
    mockFindMany.mockResolvedValue([
      { ...ROW, banned: false, banReason: "x", banExpires: null },
    ]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(false);
    expect(row?.banReason).toBeNull();
  });

  it("null banned flag is not suspended", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockFindMany.mockResolvedValue([
      { ...ROW, banned: null, banReason: "x", banExpires: null },
    ]);

    const [row] = await getUserAccountsQuery();

    expect(row?.suspended).toBe(false);
    expect(row?.banReason).toBeNull();
  });

  it("stale cached admin with context role user → notFound before the query", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
    mockGetOrgContext.mockResolvedValue({ userRole: "user" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("context role user and no admin → notFound before the query", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({ userRole: "user" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("admin check passing but context admin missing → notFound", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({ userRole: "admin" });

    await expect(getUserAccountsQuery()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("superadmin context role is allowed", async () => {
    mockGetAdminUserOrNull.mockResolvedValue({ id: "s1" });
    mockGetOrgContext.mockResolvedValue({ userRole: "superadmin" });
    mockFindMany.mockResolvedValue([ROW]);

    await expect(getUserAccountsQuery()).resolves.toHaveLength(1);
  });
});
