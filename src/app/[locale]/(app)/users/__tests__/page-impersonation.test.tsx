import { beforeEach, describe, expect, it, vi } from "vitest";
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
    return null;
  },
}));
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: () => null,
}));

import UsersPage from "../page";

function contextWith(impersonatedBy: string | null) {
  return {
    userId: "u1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "superadmin",
    serviceMode: false,
    impersonatedBy,
  };
}

async function renderPage() {
  render(
    await UsersPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

describe("/users impersonation wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes impersonating=true to UsersManager when the session is impersonated", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextWith("u-super"));

    await renderPage();

    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({ impersonating: true }),
    );
  });

  it("passes impersonating=false to UsersManager for a normal session", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextWith(null));

    await renderPage();

    expect(usersManagerProps).toHaveBeenCalledWith(
      expect.objectContaining({ impersonating: false }),
    );
  });
});
