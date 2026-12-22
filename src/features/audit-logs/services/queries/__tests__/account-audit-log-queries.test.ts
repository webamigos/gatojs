import { beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession, mockPrisma, mockRedirect } = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
  mockPrisma: {
    accountAuditLog: { findMany: vi.fn(), count: vi.fn() },
    user: { findMany: vi.fn() },
  },
  mockRedirect: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));

import { listAccountAuditLogsQuery } from "../account-audit-log-queries";

const ADMIN_ID = "01a27925-0900-7000-8000-000000000001";

function signIn(role: string | null) {
  currentSession.value = {
    user: { id: ADMIN_ID, role },
    session: { id: "session-1", activeOrganizationId: null },
  };
}

function expectNoDatabaseAccess() {
  expect(mockPrisma.accountAuditLog.findMany).not.toHaveBeenCalled();
  expect(mockPrisma.accountAuditLog.count).not.toHaveBeenCalled();
  expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
}

beforeEach(() => {
  currentSession.value = null;
  mockPrisma.accountAuditLog.findMany.mockResolvedValue([]);
  mockPrisma.accountAuditLog.count.mockResolvedValue(0);
  mockPrisma.user.findMany.mockResolvedValue([]);
  mockRedirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("listAccountAuditLogsQuery access", () => {
  it.each([["user"], ["owner"], ["ADMIN"], ["user,admin"], [""], [null]])(
    "gives null to the role %j before any database access",
    async (role) => {
      signIn(role);

      await expect(
        listAccountAuditLogsQuery({}, "Europe/Warsaw"),
      ).resolves.toBeNull();

      expectNoDatabaseAccess();
    },
  );

  it("redirects to the sign-in page without a session, before any database access", async () => {
    await expect(
      listAccountAuditLogsQuery({}, "Europe/Warsaw"),
    ).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
    expectNoDatabaseAccess();
  });

  it.each([["admin"], ["superadmin"]])(
    "gives the role %s an empty page when there are no rows",
    async (role) => {
      signIn(role);

      await expect(
        listAccountAuditLogsQuery({}, "Europe/Warsaw"),
      ).resolves.toEqual({
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 25,
      });
    },
  );

  it("does not turn a database failure into an empty page", async () => {
    signIn("admin");
    mockPrisma.accountAuditLog.findMany.mockRejectedValue(new Error("db down"));

    await expect(
      listAccountAuditLogsQuery({}, "Europe/Warsaw"),
    ).rejects.toThrow("db down");
  });

  it("filters by days without an active organization", async () => {
    signIn("admin");

    await expect(
      listAccountAuditLogsQuery(
        { from: "2026-12-18", to: "2026-12-18" },
        "Europe/Warsaw",
      ),
    ).resolves.toMatchObject({ items: [], currentPage: 1 });
  });
});
