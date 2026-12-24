import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";
import { usersMessages } from "./messages";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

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
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: vi.fn() } },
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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { UsersManager } from "../users-manager";

const USER: UserAccountListItem = {
  id: "user-1",
  name: "Jan Kowalski",
  email: "jan@firma.pl",
  role: "user",
  emailVerified: true,
  createdAt: new Date("2026-03-29T01:30:00Z"),
  suspended: false,
  banReason: null,
  banExpires: null,
  organizationRole: null,
  twoFactorEnabled: false,
};

function renderIn(timezone: string) {
  return render(
    <TestIntlProvider locale="pl" messages={usersMessages}>
      <TimezoneProvider timezone={timezone}>
        <UsersManager
          result={onlyPage([USER])}
          filters={NEWEST_FIRST}
          currentUserId="admin-1"
          currentUserRole="superadmin"
          adminImpersonation={false}
          impersonating={false}
          organizationId="org-1"
          currentOrgRole="member"
          multiOrg={false}
          roles={["admin", "member"]}
        />
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("UsersManager dates in organization time", () => {
  it("renders created 2026-03-29T01:30:00Z as 29.03.2026 for Europe/Warsaw", () => {
    renderIn("Europe/Warsaw");

    expect(screen.getByText("29.03.2026")).toBeInTheDocument();
  });

  it("renders created 2026-03-29T01:30:00Z as 28.03.2026 (previous day) for America/New_York", () => {
    renderIn("America/New_York");

    expect(screen.getByText("28.03.2026")).toBeInTheDocument();
    expect(screen.queryByText("29.03.2026")).toBeNull();
  });
});
