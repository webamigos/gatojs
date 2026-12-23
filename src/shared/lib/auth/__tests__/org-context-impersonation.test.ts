import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockMemberFindFirst, mockOrganizationFindUnique } =
  vi.hoisted(() => ({
    mockGetSession: vi.fn(),
    mockMemberFindFirst: vi.fn(),
    mockOrganizationFindUnique: vi.fn(),
  }));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
  },
}));

import { getOrgContext, NoOrganizationError } from "../org-context";

function authoritativeSession(input: {
  userId: string;
  role?: string;
  activeOrganizationId: string | null;
  impersonatedBy?: string | null;
}) {
  const session: Record<string, unknown> = {
    activeOrganizationId: input.activeOrganizationId,
  };
  if (input.impersonatedBy !== undefined) {
    session.impersonatedBy = input.impersonatedBy;
  }
  return { user: { id: input.userId, role: input.role ?? "user" }, session };
}

const MEMBER_ROW = { role: "member", organization: { timezone: null } };

beforeEach(() => {
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockOrganizationFindUnique.mockResolvedValue({ timezone: null });
});

describe("getOrgContext: impersonatedBy", () => {
  it("an impersonation session of a member returns the target as userId and the actor as impersonatedBy", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "u-target",
        activeOrganizationId: "org-a",
        impersonatedBy: "u-admin",
      }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    await expect(getOrgContext()).resolves.toStrictEqual({
      userId: "u-target",
      organizationId: "org-a",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: "u-admin",
    });
  });

  it("the actor's id is never mistaken for the acting user", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "u-target",
        activeOrganizationId: "org-a",
        impersonatedBy: "u-admin",
      }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    const context = await getOrgContext();

    expect(context.userId).toBe("u-target");
    expect(context.impersonatedBy).toBe("u-admin");
    expect(mockMemberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: "org-a", userId: "u-target" },
      }),
    );
  });

  it("a session without the field returns impersonatedBy null", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({ userId: "u1", activeOrganizationId: "org-a" }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    const context = await getOrgContext();

    expect(context).toHaveProperty("impersonatedBy", null);
  });

  it("a session with impersonatedBy null returns null", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "u1",
        activeOrganizationId: "org-a",
        impersonatedBy: null,
      }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    await expect(getOrgContext()).resolves.toHaveProperty(
      "impersonatedBy",
      null,
    );
  });

  it("the value comes from the response of a read that bypasses the cookie cache, never from the cached one", async () => {
    mockGetSession.mockImplementation(
      async (args: { query?: { disableCookieCache?: boolean } }) =>
        args.query?.disableCookieCache === true
          ? authoritativeSession({
              userId: "u-target",
              activeOrganizationId: "org-a",
              impersonatedBy: "u-admin",
            })
          : authoritativeSession({
              userId: "u-target",
              activeOrganizationId: "org-a",
              impersonatedBy: null,
            }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    const context = await getOrgContext();

    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledWith(
      expect.objectContaining({ query: { disableCookieCache: true } }),
    );
    expect(context.impersonatedBy).toBe("u-admin");
  });

  it("a stale cache that still shows impersonation cannot leak into a context after stop", async () => {
    mockGetSession.mockImplementation(
      async (args: { query?: { disableCookieCache?: boolean } }) =>
        args.query?.disableCookieCache === true
          ? authoritativeSession({
              userId: "u-admin",
              activeOrganizationId: "org-a",
              impersonatedBy: null,
            })
          : authoritativeSession({
              userId: "u-target",
              activeOrganizationId: "org-a",
              impersonatedBy: "u-admin",
            }),
    );
    mockMemberFindFirst.mockResolvedValue(MEMBER_ROW);

    await expect(getOrgContext()).resolves.toMatchObject({
      userId: "u-admin",
      impersonatedBy: null,
    });
  });

  it("a superadmin entering an organization without membership gets serviceMode true and impersonatedBy null", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "sa-1",
        role: "superadmin",
        activeOrganizationId: "org-a",
        impersonatedBy: null,
      }),
    );
    mockMemberFindFirst.mockResolvedValue(null);
    mockOrganizationFindUnique.mockResolvedValue({ timezone: null });

    await expect(getOrgContext()).resolves.toStrictEqual({
      userId: "sa-1",
      organizationId: "org-a",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      timezone: "UTC",
      impersonatedBy: null,
    });
  });

  it("a superadmin who is a member of the organization gets impersonatedBy null with serviceMode false", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "sa-1",
        role: "superadmin",
        activeOrganizationId: "org-a",
      }),
    );
    mockMemberFindFirst.mockResolvedValue({
      role: "owner",
      organization: { timezone: null },
    });

    await expect(getOrgContext()).resolves.toMatchObject({
      serviceMode: false,
      impersonatedBy: null,
    });
  });

  it("an impersonation session without an active organization is still refused", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "u-target",
        activeOrganizationId: null,
        impersonatedBy: "u-admin",
      }),
    );

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("an impersonation session whose target left the organization is refused, not downgraded to service mode", async () => {
    mockGetSession.mockResolvedValue(
      authoritativeSession({
        userId: "u-target",
        activeOrganizationId: "org-a",
        impersonatedBy: "u-admin",
      }),
    );
    mockMemberFindFirst.mockResolvedValue(null);

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
  });
});
