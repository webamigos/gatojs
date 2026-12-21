import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePrisma, type FakePrisma } from "@/test/fake-prisma";

const { db, mockGetAdminUserOrNull, mockGetOrgContext } = vi.hoisted(() => ({
  db: { current: null as unknown as FakePrisma },
  mockGetAdminUserOrNull: vi.fn(),
  mockGetOrgContext: vi.fn(),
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
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { getUserAccountsQuery } from "../user-account-queries";

function user(id: string, createdAt: string) {
  return {
    id,
    name: id,
    email: `${id}@example.com`,
    role: "user",
    emailVerified: true,
    createdAt: new Date(createdAt),
    banned: false,
    banReason: null,
    banExpires: null,
  };
}

beforeEach(() => {
  db.current = createFakePrisma({
    users: [
      user("u", "2026-01-01T00:00:00Z"),
      user("nobody", "2026-01-02T00:00:00Z"),
      user("admin-of-b", "2026-01-03T00:00:00Z"),
      user("legacy", "2026-01-04T00:00:00Z"),
    ],
    organizations: [
      { id: "org-b", name: "Org B", slug: "org-b" },
      { id: "org-a", name: "Org A", slug: "org-a" },
    ],
    members: [
      { id: "m-u-b", organizationId: "org-b", userId: "u", role: "admin" },
      {
        id: "m-admin-b",
        organizationId: "org-b",
        userId: "admin-of-b",
        role: "admin",
      },
      { id: "m-u-a", organizationId: "org-a", userId: "u", role: "accountant" },
      {
        id: "m-legacy-b",
        organizationId: "org-b",
        userId: "legacy",
        role: "owner",
      },
      {
        id: "m-legacy-a",
        organizationId: "org-a",
        userId: "legacy",
        role: "member",
      },
    ],
    sessions: [],
  }).prisma;
  mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1" });
  mockGetOrgContext.mockResolvedValue({
    userId: "admin-1",
    organizationId: "org-a",
    userRole: "admin",
  });
});

async function rolesById(): Promise<Record<string, string | null>> {
  const rows = await getUserAccountsQuery();
  return Object.fromEntries(rows.map((row) => [row.id, row.organizationRole]));
}

describe("getUserAccountsQuery: organizationRole", () => {
  it("in A: accountant for U, none for a user without membership and for an admin of B only", async () => {
    expect(await rolesById()).toEqual({
      u: "accountant",
      nobody: null,
      "admin-of-b": null,
      legacy: "member",
    });
  });

  it("in B: the roles held in B", async () => {
    mockGetOrgContext.mockResolvedValue({
      userId: "admin-1",
      organizationId: "org-b",
      userRole: "admin",
    });

    expect(await rolesById()).toEqual({
      u: "admin",
      nobody: null,
      "admin-of-b": "admin",
      legacy: "owner",
    });
  });

  it("keeps the order newest first", async () => {
    const rows = await getUserAccountsQuery();

    expect(rows.map((row) => row.id)).toEqual([
      "legacy",
      "admin-of-b",
      "nobody",
      "u",
    ]);
  });
});
