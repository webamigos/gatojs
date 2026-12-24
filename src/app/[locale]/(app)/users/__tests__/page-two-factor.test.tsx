import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "@/features/users/i18n/en.json";
import { TestIntlProvider } from "@/test/intl";

const { gatoConfig } = vi.hoisted(() => ({
  gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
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
  listUserAccountsQuery: vi.fn(async () => ({
    items: [
      {
        id: "u1",
        name: "Jan Kowalski",
        email: "jan@example.com",
        role: "user",
        emailVerified: true,
        organizationRole: "member",
        twoFactorEnabled: true,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        suspended: false,
        banReason: null,
        banExpires: null,
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  })),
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

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  gatoConfig.auth = {};
});

async function openAccountMenu(): Promise<(string | null)[]> {
  const page = await UsersPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve({}),
  });
  render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
    >
      {page}
    </TestIntlProvider>,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: /^Account actions/ }));
  await screen.findByRole("menu");
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

describe("/users account menu and the two-factor setting", () => {
  it("offers the reset when the setting is on and the user has the factor", async () => {
    gatoConfig.auth = { twoFactor: true };

    expect(await openAccountMenu()).toEqual([
      "Suspend account",
      "Send password reset link",
      "Sign out everywhere",
      "Reset two-factor authentication",
    ]);
  });

  it.each([
    ["off", { twoFactor: false }],
    ["not set", {}],
  ])("has no reset when the setting is %s", async (_label, auth) => {
    gatoConfig.auth = auth;

    expect(await openAccountMenu()).toEqual([
      "Suspend account",
      "Send password reset link",
      "Sign out everywhere",
    ]);
  });
});
