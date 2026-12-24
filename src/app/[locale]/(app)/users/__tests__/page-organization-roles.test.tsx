import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const { mockRequireModuleAccess, usersManagerProps } = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  usersManagerProps: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: vi.fn().mockResolvedValue({
    items: [],
    totalItems: 0,
    totalPages: 0,
    currentPage: 1,
    pageSize: 50,
  }),
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({ listOrganizationMembersQuery: vi.fn() }),
);
vi.mock("@/features/users/components/users-manager", () => ({
  UsersManager: (props: unknown) => {
    usersManagerProps(props);
    return <div>users-manager</div>;
  },
}));
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: () => <div>organization-members</div>,
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import UsersPage from "../page";

const params = Promise.resolve({ locale: "en" });

describe("/users under custom organization roles", () => {
  it.each([
    ["admin", "member", false],
    ["admin", null, false],
    ["superadmin", "owner", true],
  ] as const)(
    "global %s with member role %s → UsersManager gets every role but owner",
    async (userRole, memberRole, serviceMode) => {
      mockRequireModuleAccess.mockResolvedValue({
        userId: "u1",
        organizationId: "org-1",
        orgRole: memberRole,
        memberRole,
        userRole,
        serviceMode,
        impersonatedBy: null,
        timezone: "UTC",
      });

      render(await UsersPage({ params, searchParams: Promise.resolve({}) }));

      expect(usersManagerProps).toHaveBeenCalledWith(
        expect.objectContaining({
          roles: [
            "admin",
            "member",
            "accountant",
            "office-admin",
            "files-admin",
            "trusted-admin",
          ],
        }),
      );
    },
  );
});
