import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import { TestIntlProvider } from "@/test/intl";

const { mockListOrganizationMembersQuery } = vi.hoisted(() => ({
  mockListOrganizationMembersQuery: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: true },
}));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(async () => ({
    userId: "me",
    organizationId: "org-1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
  })),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("search=jan&page=2"),
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({ listOrganizationMembersQuery: mockListOrganizationMembersQuery }),
);
vi.mock(
  "@/features/organizations/services/commands/resend-invitation-command",
  () => ({ resendInvitationCommand: vi.fn() }),
);
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: vi.fn(),
}));
vi.mock("@/features/users/components/users-manager", () => ({
  UsersManager: () => null,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { organization: {} },
}));

import UsersPage from "../page";

describe("/users?search=jan&page=2 for an organization owner", () => {
  it("shows the search, the second page of members and the invitations", async () => {
    mockListOrganizationMembersQuery.mockResolvedValue({
      organizationName: "Acme",
      currentUserId: "me",
      currentRole: "owner",
      members: {
        items: [
          {
            memberId: "m1",
            userId: "u1",
            name: "Jan Kowalski",
            email: "jan@example.com",
            role: "member",
            suspended: false,
            assignableRoles: ["admin", "member"],
            joinedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        totalItems: 51,
        totalPages: 2,
        currentPage: 2,
        pageSize: 50,
      },
      invitations: [
        {
          id: "i1",
          email: "guest@example.com",
          role: "member",
          status: "pending",
          expiresAt: null,
          expired: false,
        },
      ],
      inviteRoles: ["admin", "member"],
    });

    const page = await UsersPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({ search: "jan", page: "2" }),
    });
    render(
      <TestIntlProvider
        locale="en"
        messages={{ ...coreEn, organizations: organizationsEn }}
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
    expect(screen.getByText("guest@example.com")).toBeInTheDocument();
    expect(mockListOrganizationMembersQuery).toHaveBeenCalledTimes(1);
  });
});
