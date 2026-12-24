import type { ComponentType } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "../../i18n/en.json";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";

const { mockSetOrganizationRoleCommand, mockToastSuccess } = vi.hoisted(() => ({
  mockSetOrganizationRoleCommand: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("../../services/commands/set-organization-role-command", () => ({
  setOrganizationRoleCommand: mockSetOrganizationRoleCommand,
}));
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
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: vi.fn() } },
}));
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { UsersManager } from "../users-manager";

const ACCOUNTANT_U: UserAccountListItem = {
  id: "u-accountant",
  name: "Ula",
  email: "ula@acme.test",
  role: "user",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  suspended: false,
  banReason: null,
  banExpires: null,
  organizationRole: "accountant",
  twoFactorEnabled: false,
};

function renderUsers(serviceMode: boolean) {
  return render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
    >
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-1"
        organizationName="Acme"
      >
        <UsersManager
          result={onlyPage([ACCOUNTANT_U])}
          filters={NEWEST_FIRST}
          currentUserId="super-1"
          currentUserRole="superadmin"
          adminImpersonation={false}
          organizationId="org-1"
          currentOrgRole={null}
          multiOrg={false}
          impersonating={false}
          roles={[
            "admin",
            "member",
            "accountant",
            "office-admin",
            "files-admin",
            "trusted-admin",
          ]}
        />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

async function chooseFilesAdmin(user: ReturnType<typeof userEvent.setup>) {
  const row = screen
    .getAllByText("ula@acme.test")[0]
    .closest("tr") as HTMLElement;
  await user.click(within(row).getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "Files admin" }));
}

async function findServiceModeDialog() {
  const heading = await screen.findByText("Service mode");
  const dialog = heading.closest('[role="alertdialog"],[role="dialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("No service mode confirmation dialog");
  }
  return within(dialog);
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

describe("UsersManager organization role change in service mode", () => {
  it("asks for confirmation before calling the command", async () => {
    const user = userEvent.setup();
    renderUsers(true);

    await chooseFilesAdmin(user);

    const confirmation = await findServiceModeDialog();
    expect(
      confirmation.getByText(
        "You are changing data of organization Acme in service mode.",
      ),
    ).toBeInTheDocument();
    expect(mockSetOrganizationRoleCommand).not.toHaveBeenCalled();
  });

  it("Cancel leaves the role unchanged and shows no toast", async () => {
    const user = userEvent.setup();
    renderUsers(true);

    await chooseFilesAdmin(user);
    const confirmation = await findServiceModeDialog();
    await user.click(confirmation.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(screen.queryByText("Service mode")).not.toBeInTheDocument(),
    );
    expect(mockSetOrganizationRoleCommand).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("Change calls the command with the confirmation of the active organization", async () => {
    mockSetOrganizationRoleCommand.mockResolvedValue({
      success: true,
      data: { userId: "u-accountant", role: "files-admin" },
    });
    const user = userEvent.setup();
    renderUsers(true);

    await chooseFilesAdmin(user);
    const confirmation = await findServiceModeDialog();
    await user.click(confirmation.getByRole("button", { name: "Change" }));

    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Organization role changed",
      ),
    );
    expect(mockSetOrganizationRoleCommand).toHaveBeenCalledTimes(1);
    expect(mockSetOrganizationRoleCommand).toHaveBeenCalledWith(
      { userId: "u-accountant", role: "files-admin" },
      { serviceModeConfirmed: true, organizationId: "org-1" },
    );
  });

  it("outside service mode calls the command at once with the user and the role", async () => {
    mockSetOrganizationRoleCommand.mockResolvedValue({
      success: true,
      data: { userId: "u-accountant", role: "files-admin" },
    });
    const user = userEvent.setup();
    renderUsers(false);

    await chooseFilesAdmin(user);

    await waitFor(() =>
      expect(mockSetOrganizationRoleCommand).toHaveBeenCalledTimes(1),
    );
    expect(mockSetOrganizationRoleCommand.mock.calls[0]?.[0]).toEqual({
      userId: "u-accountant",
      role: "files-admin",
    });
    expect(screen.queryByText("Service mode")).not.toBeInTheDocument();
  });
});
