import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreMessagesEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "../../i18n/en.json";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";

vi.mock("../../services/commands/ban-user-command", () => ({
  banUserCommand: vi.fn(),
}));
vi.mock("../../services/commands/unban-user-command", () => ({
  unbanUserCommand: vi.fn(),
}));
vi.mock("../../services/commands/send-password-reset-command", () => ({
  sendPasswordResetCommand: vi.fn(),
}));
vi.mock("../../services/commands/revoke-user-sessions-command", () => ({
  revokeUserSessionsCommand: vi.fn(),
}));
vi.mock("../../services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock("../../services/commands/start-impersonation-command", () => ({
  startImpersonationCommand: vi.fn(),
}));
vi.mock("../../services/commands/set-organization-role-command", () => ({
  setOrganizationRoleCommand: vi.fn(),
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
}));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: ComponentType) => Base,
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { UsersManager } from "../users-manager";

const HINT = "Not available while you act as another user";
const messages = {
  ...coreMessagesEn,
  users: usersEn,
  organizations: organizationsEn,
};

const TARGET: UserAccountListItem = {
  id: "user-1",
  name: "Jan Kowalski",
  email: "jan@firma.pl",
  role: "user",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  suspended: false,
  banReason: null,
  banExpires: null,
  organizationRole: null,
  twoFactorEnabled: false,
};

function renderManager(impersonating: boolean) {
  return render(
    <TestIntlProvider locale="en" messages={messages}>
      <UsersManager
        result={onlyPage([TARGET])}
        filters={NEWEST_FIRST}
        currentUserId="admin-1"
        currentUserRole="superadmin"
        adminImpersonation={false}
        organizationId="org-1"
        currentOrgRole="member"
        multiOrg={false}
        roles={["admin", "member"]}
        impersonating={impersonating}
      />
    </TestIntlProvider>,
  );
}

describe("UsersManager while impersonating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("disables the invite control and shows the hint", () => {
    renderManager(true);

    expect(screen.getByRole("button", { name: "Invite user" })).toBeDisabled();
    expect(screen.getByText(HINT)).toBeVisible();
  });

  it("disables the Sign in as control in the row", () => {
    renderManager(true);

    expect(screen.getByRole("button", { name: "Sign in as" })).toBeDisabled();
  });

  it("disables the row account actions menu", () => {
    renderManager(true);

    expect(
      screen.getByRole("button", { name: /^Account actions/ }),
    ).toBeDisabled();
  });

  it("shows the hint exactly once however many rows there are", () => {
    renderManager(true);

    expect(screen.getAllByText(HINT)).toHaveLength(1);
  });
});

describe("UsersManager while not impersonating", () => {
  it("keeps the invite, Sign in as and account actions controls enabled", () => {
    renderManager(false);

    expect(screen.getByRole("button", { name: "Invite user" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sign in as" })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /^Account actions/ }),
    ).toBeEnabled();
  });

  it("shows no hint", () => {
    renderManager(false);

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
