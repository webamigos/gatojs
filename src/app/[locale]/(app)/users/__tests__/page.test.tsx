import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const {
  mockRequireModuleAccess,
  mockListUserAccountsQuery,
  mockListOrganizationMembersQuery,
  usersManagerProps,
  organizationMembersProps,
  mockEnv,
  gatoConfig,
} = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  mockListUserAccountsQuery: vi.fn(),
  mockListOrganizationMembersQuery: vi.fn(),
  usersManagerProps: vi.fn(),
  organizationMembersProps: vi.fn(),
  mockEnv: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
  gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (
    await import("@/test/fixtures/organization-roles")
  ).coreModulesUnder({}),
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: mockListUserAccountsQuery,
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({ listOrganizationMembersQuery: mockListOrganizationMembersQuery }),
);
vi.mock("@/features/users/components/users-manager", () => ({
  UsersManager: (props: unknown) => {
    usersManagerProps(props);
    return <div>users-manager</div>;
  },
}));
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: (props: unknown) => {
    organizationMembersProps(props);
    return <div>organization-members</div>;
  },
}));

import UsersPage from "../page";

const params = Promise.resolve({ locale: "pl" });
const searchParams = Promise.resolve({});
const ACCOUNTS = {
  items: [{ id: "u2", email: "u2@firma.pl" }],
  totalItems: 120,
  totalPages: 3,
  currentPage: 2,
  pageSize: 50,
};
const MEMBERS_DATA = {
  organizationName: "Org",
  currentUserId: "u1",
  currentRole: "owner",
  members: {
    items: [{ memberId: "m1", email: "m1@firma.pl" }],
    totalItems: 70,
    totalPages: 2,
    currentPage: 2,
    pageSize: 50,
  },
  invitations: [{ id: "i1", email: "i1@firma.pl" }],
  inviteRoles: ["admin", "member"],
};

function contextFor(userRole: string, orgRole: string | null = "member") {
  return {
    userId: "u1",
    organizationId: "org-1",
    orgRole,
    memberRole: orgRole,
    userRole,
  };
}

describe("/users", () => {
  beforeEach(() => {
    mockEnv.ADMIN_IMPERSONATION = false;
    mockEnv.MULTI_ORG = false;
    gatoConfig.auth = {};
    mockListUserAccountsQuery.mockResolvedValue(ACCOUNTS);
    mockListOrganizationMembersQuery.mockResolvedValue(MEMBERS_DATA);
  });

  it("strona jest chroniona dostępem do modułu users", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));

    render(await UsersPage({ params, searchParams }));

    expect(mockRequireModuleAccess).toHaveBeenCalledWith("users");
  });

  it.each([["superadmin"], ["admin"]])(
    "%s → UsersManager z listą wszystkich kont",
    async (userRole) => {
      mockRequireModuleAccess.mockResolvedValue(contextFor(userRole));

      render(await UsersPage({ params, searchParams }));

      expect(screen.getByText("users-manager")).toBeInTheDocument();
      expect(
        screen.queryByText("organization-members"),
      ).not.toBeInTheDocument();
      expect(usersManagerProps).toHaveBeenCalledWith(
        expect.objectContaining({ result: ACCOUNTS, currentUserId: "u1" }),
      );
      expect(mockListOrganizationMembersQuery).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["superadmin", false],
    ["superadmin", true],
    ["admin", false],
    ["admin", true],
  ] as const)(
    "%s przy ADMIN_IMPERSONATION=%s → UsersManager dostaje rolę bieżącego użytkownika i flagę impersonacji",
    async (userRole, adminImpersonation) => {
      mockEnv.ADMIN_IMPERSONATION = adminImpersonation;
      mockRequireModuleAccess.mockResolvedValue(contextFor(userRole));

      render(await UsersPage({ params, searchParams }));

      expect(usersManagerProps).toHaveBeenCalledWith(
        expect.objectContaining({
          currentUserId: "u1",
          currentUserRole: userRole,
          adminImpersonation,
        }),
      );
    },
  );

  it("global admin with MULTI_ORG on → UsersManager gets the organization, the organization role and multiOrg", async () => {
    mockEnv.MULTI_ORG = true;
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin", "member"));

    render(await UsersPage({ params, searchParams }));

    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-1",
        currentOrgRole: "member",
        multiOrg: true,
      }),
    );
  });

  it("superadmin without membership and MULTI_ORG off → UsersManager gets currentOrgRole null and multiOrg false", async () => {
    mockRequireModuleAccess.mockResolvedValue({
      ...contextFor("superadmin", null),
      organizationId: "org-2",
    });

    render(await UsersPage({ params, searchParams }));

    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-2",
        currentOrgRole: null,
        multiOrg: false,
      }),
    );
  });

  it.each([
    ["no auth settings", {}, true],
    ["magic link on and passwords left on", { magicLink: true }, true],
    [
      "passwords turned off",
      { magicLink: true, password: { enabled: false } },
      false,
    ],
  ])(
    "with %s UsersManager gets the matching passwordEnabled",
    async (_label, authSettings, passwordEnabled) => {
      gatoConfig.auth = authSettings;
      mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));

      render(await UsersPage({ params, searchParams }));

      expect(usersManagerProps).toHaveBeenLastCalledWith(
        expect.objectContaining({ passwordEnabled }),
      );
    },
  );

  it("UsersManager gets exactly the page of users, the filters, the viewer and the organization props", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));

    render(await UsersPage({ params, searchParams }));

    expect(
      Object.keys(usersManagerProps.mock.calls[0][0] as object).sort(),
    ).toEqual([
      "adminImpersonation",
      "currentOrgRole",
      "currentUserId",
      "currentUserRole",
      "filters",
      "impersonating",
      "multiOrg",
      "organizationId",
      "passwordEnabled",
      "result",
      "roles",
      "twoFactorEnabled",
    ]);
  });

  it.each([["superadmin"], ["admin"]])(
    "%s without organization roles in the config → UsersManager gets admin and member as roles",
    async (userRole) => {
      mockRequireModuleAccess.mockResolvedValue(contextFor(userRole));

      render(await UsersPage({ params, searchParams }));

      expect(usersManagerProps).toHaveBeenCalledWith(
        expect.objectContaining({ roles: ["admin", "member"] }),
      );
    },
  );

  it("organization admin → OrganizationMembers gets the invitation roles of the members data", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("user", "admin"));
    mockListOrganizationMembersQuery.mockResolvedValue({
      ...MEMBERS_DATA,
      currentRole: "admin",
      inviteRoles: ["member"],
    });

    render(await UsersPage({ params, searchParams }));

    expect(organizationMembersProps).toHaveBeenCalledWith(
      expect.objectContaining({ inviteRoles: ["member"] }),
    );
  });

  it.each([["owner"], ["admin"]])(
    "owner/admin organizacji (%s) bez roli globalnej → członkowie organizacji, bez listy kont",
    async (orgRole) => {
      mockRequireModuleAccess.mockResolvedValue(contextFor("user", orgRole));

      render(await UsersPage({ params, searchParams }));

      expect(screen.getByText("organization-members")).toBeInTheDocument();
      expect(screen.queryByText("users-manager")).not.toBeInTheDocument();
      expect(mockListUserAccountsQuery).not.toHaveBeenCalled();
    },
  );

  it.each([["owner"], ["admin"], ["member"]])(
    "an organization %s who is not a global admin sees the members and the address does not start the users query",
    async (orgRole) => {
      mockRequireModuleAccess.mockResolvedValue(contextFor("user", orgRole));

      render(
        await UsersPage({
          params,
          searchParams: Promise.resolve({ search: "jan", page: "2" }),
        }),
      );

      expect(organizationMembersProps).toHaveBeenCalledWith({
        organizationName: "Org",
        currentUserId: "u1",
        currentRole: "owner",
        result: {
          items: [{ memberId: "m1", email: "m1@firma.pl" }],
          totalItems: 70,
          totalPages: 2,
          currentPage: 2,
          pageSize: 50,
        },
        filters: {
          search: "jan",
          status: undefined,
          sortBy: "joinedAt",
          sortDir: "asc",
          pageSize: 50,
          page: 2,
        },
        invitations: [{ id: "i1", email: "i1@firma.pl" }],
        inviteRoles: ["admin", "member"],
        actions: expect.objectContaining({
          props: {
            id: "app.list.actions",
            context: { list: "organizations.members" },
            viewer: { userRole: "user", orgRole, multiOrg: false },
          },
        }),
      });
      expect(usersManagerProps).not.toHaveBeenCalled();
      expect(mockListUserAccountsQuery).not.toHaveBeenCalled();
    },
  );

  it("gives the members query and OrganizationMembers the filters from the address", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("user", "owner"));

    render(
      await UsersPage({
        params,
        searchParams: Promise.resolve({
          search: " jan ",
          status: "suspended",
          sortBy: "email",
          sortDir: "desc",
          pageSize: "25",
          page: "2",
        }),
      }),
    );

    expect(mockListOrganizationMembersQuery).toHaveBeenCalledTimes(1);
    const [input] = mockListOrganizationMembersQuery.mock.calls[0];
    expect(String(input.search).trim()).toBe("jan");
    expect(input).toMatchObject({
      status: "suspended",
      sortBy: "email",
      sortDir: "desc",
    });
    expect(String(input.pageSize)).toBe("25");
    expect(String(input.page)).toBe("2");
    expect(organizationMembersProps).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {
          search: "jan",
          status: "suspended",
          sortBy: "email",
          sortDir: "desc",
          pageSize: 25,
          page: 2,
        },
      }),
    );
  });

  it.each([
    ["nothing", {}],
    [
      "values that are not allowed",
      {
        search: "   ",
        status: "banned",
        sortBy: "createdAt",
        sortDir: "sideways",
        pageSize: "5000",
        page: "-1",
      },
    ],
    [
      "repeated parameters",
      { search: ["jan", "ann"], sortBy: ["name", "email"], page: ["2", "3"] },
    ],
  ])("an address with %s gives the oldest members", async (_label, raw) => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("user", "owner"));

    render(await UsersPage({ params, searchParams: Promise.resolve(raw) }));

    expect(organizationMembersProps).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {
          search: undefined,
          status: undefined,
          sortBy: "joinedAt",
          sortDir: "asc",
          pageSize: 50,
          page: 1,
        },
      }),
    );
  });

  it("fails instead of showing an empty list when the members cannot be read", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("user", "owner"));
    mockListOrganizationMembersQuery.mockRejectedValue(
      new Error("DATABASE_DOWN"),
    );

    await expect(UsersPage({ params, searchParams })).rejects.toThrow(
      "DATABASE_DOWN",
    );
  });

  it("reads no list when the module access is refused", async () => {
    mockRequireModuleAccess.mockRejectedValue(new Error("NEXT_NOT_FOUND"));

    await expect(UsersPage({ params, searchParams })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockListUserAccountsQuery).not.toHaveBeenCalled();
    expect(mockListOrganizationMembersQuery).not.toHaveBeenCalled();
  });

  it("fails instead of showing an empty list when the users cannot be read", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));
    mockListUserAccountsQuery.mockRejectedValue(new Error("DATABASE_DOWN"));

    await expect(UsersPage({ params, searchParams })).rejects.toThrow(
      "DATABASE_DOWN",
    );
  });

  it("gives the query and UsersManager the filters from the address", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));

    render(
      await UsersPage({
        params,
        searchParams: Promise.resolve({
          search: " jan ",
          status: "suspended",
          sortBy: "name",
          sortDir: "desc",
          pageSize: "25",
          page: "2",
        }),
      }),
    );

    expect(mockListUserAccountsQuery).toHaveBeenCalledTimes(1);
    const [input] = mockListUserAccountsQuery.mock.calls[0];
    expect(String(input.search).trim()).toBe("jan");
    expect(input).toMatchObject({
      status: "suspended",
      sortBy: "name",
      sortDir: "desc",
    });
    expect(String(input.pageSize)).toBe("25");
    expect(String(input.page)).toBe("2");
    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {
          search: "jan",
          status: "suspended",
          sortBy: "name",
          sortDir: "desc",
          pageSize: 25,
          page: 2,
        },
      }),
    );
  });

  it.each([
    ["nothing", {}],
    [
      "values that are not allowed",
      {
        search: "   ",
        status: "banned",
        sortBy: "banReason",
        sortDir: "sideways",
        pageSize: "5000",
        page: "-1",
      },
    ],
    [
      "repeated parameters",
      {
        search: ["jan", "ann"],
        status: ["suspended", "suspended"],
        sortBy: ["name", "email"],
        pageSize: ["25", "100"],
        page: ["2", "3"],
      },
    ],
  ])("an address with %s gives the newest accounts", async (_label, raw) => {
    mockRequireModuleAccess.mockResolvedValue(contextFor("admin"));

    render(await UsersPage({ params, searchParams: Promise.resolve(raw) }));

    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {
          search: undefined,
          status: undefined,
          sortBy: "createdAt",
          sortDir: "desc",
          pageSize: 50,
          page: 1,
        },
      }),
    );
  });
});
