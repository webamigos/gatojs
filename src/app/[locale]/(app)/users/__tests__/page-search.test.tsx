import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "@/features/users/i18n/en.json";
import { TestIntlProvider } from "@/test/intl";

const { mockListUserAccountsQuery } = vi.hoisted(() => ({
  mockListUserAccountsQuery: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(async () => ({
    userId: "me",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "admin",
    serviceMode: false,
    impersonatedBy: null,
  })),
}));
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: mockListUserAccountsQuery,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("search=jan&page=2"),
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({ listOrganizationMembersQuery: vi.fn() }),
);
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: () => null,
}));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: vi.fn() } },
}));
vi.mock(
  "@/features/users/services/commands/start-impersonation-command",
  () => ({
    startImpersonationCommand: vi.fn(),
  }),
);
vi.mock("@/features/users/services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
}));
vi.mock("@/features/users/services/commands/ban-user-command", () => ({
  banUserCommand: vi.fn(),
}));
vi.mock("@/features/users/services/commands/unban-user-command", () => ({
  unbanUserCommand: vi.fn(),
}));
vi.mock(
  "@/features/users/services/commands/send-password-reset-command",
  () => ({
    sendPasswordResetCommand: vi.fn(),
  }),
);
vi.mock(
  "@/features/users/services/commands/revoke-user-sessions-command",
  () => ({
    revokeUserSessionsCommand: vi.fn(),
  }),
);
vi.mock("@/features/users/services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: unknown) => Base,
}));

import UsersPage from "../page";

describe("/users?search=jan&page=2", () => {
  it("shows the search in the field and the range of the second page", async () => {
    mockListUserAccountsQuery.mockResolvedValue({
      items: [
        {
          id: "u1",
          name: "Jan Kowalski",
          email: "jan@example.com",
          role: "user",
          emailVerified: true,
          organizationRole: "member",
          twoFactorEnabled: false,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          suspended: false,
          banReason: null,
          banExpires: null,
        },
      ],
      totalItems: 51,
      totalPages: 2,
      currentPage: 2,
      pageSize: 50,
    });

    const page = await UsersPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({ search: "jan", page: "2" }),
    });
    render(
      <TestIntlProvider
        locale="en"
        messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
      >
        {page}
      </TestIntlProvider>,
    );

    expect(
      screen.getByRole("searchbox", { name: "Search by name or email" }),
    ).toHaveValue("jan");
    expect(
      screen.getByRole("cell", { name: "jan@example.com" }),
    ).toBeInTheDocument();
    expect(screen.getByText("51–51 of 51")).toBeInTheDocument();
    expect(mockListUserAccountsQuery).toHaveBeenCalledTimes(1);
  });
});
