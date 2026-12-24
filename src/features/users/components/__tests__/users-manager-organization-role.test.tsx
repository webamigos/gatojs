import type { ComponentType } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "../../i18n/en.json";
import { usersMessages } from "./messages";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";

const {
  mockRun,
  mockSetOrganizationRoleCommand,
  mockToastSuccess,
  mockToastError,
} = vi.hoisted(() => ({
  mockRun: vi.fn(),
  mockSetOrganizationRoleCommand: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/shared/components/service-mode/use-service-mode-action", () => ({
  useServiceModeAction: () => ({
    run: (command: unknown, input: unknown) => mockRun(command, input),
    dialog: null,
    requestConfirmation: async () => null,
  }),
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
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
    warning: vi.fn(),
  },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { UsersManager } from "../users-manager";

const GLOBAL_ADMIN_ROLES = [
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

function account(
  overrides: Pick<UserAccountListItem, "id" | "name" | "email"> &
    Partial<UserAccountListItem>,
): UserAccountListItem {
  return {
    role: "user",
    emailVerified: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    suspended: false,
    banReason: null,
    banExpires: null,
    organizationRole: null,
    twoFactorEnabled: false,
    ...overrides,
  };
}

const ACCOUNTANT_U = account({
  id: "u-accountant",
  name: "Ula",
  email: "ula@acme.test",
  organizationRole: "accountant",
});
const OUTSIDER = account({
  id: "u-outsider",
  name: "Olek",
  email: "olek@elsewhere.test",
  organizationRole: null,
  twoFactorEnabled: false,
});

function renderUsers(input: { locale?: "en" | "pl"; roles?: string[] } = {}) {
  const locale = input.locale ?? "en";
  return render(
    <TestIntlProvider
      locale={locale}
      messages={
        locale === "pl"
          ? usersMessages
          : { ...coreEn, users: usersEn, organizations: organizationsEn }
      }
    >
      <UsersManager
        result={onlyPage([ACCOUNTANT_U, OUTSIDER])}
        filters={NEWEST_FIRST}
        currentUserId="admin-1"
        currentUserRole="admin"
        adminImpersonation={false}
        organizationId="org-1"
        currentOrgRole={null}
        multiOrg={false}
        impersonating={false}
        roles={input.roles ?? GLOBAL_ADMIN_ROLES}
      />
    </TestIntlProvider>,
  );
}

function rowOf(email: string): HTMLElement {
  const row = screen.getAllByText(email)[0].closest("tr");
  if (!(row instanceof HTMLElement)) {
    throw new Error(`No row for ${email}`);
  }
  return row;
}

async function chooseRole(label: string) {
  const user = userEvent.setup();
  await user.click(within(rowOf("ula@acme.test")).getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: label }));
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  mockRun.mockReset();
});

describe("UsersManager organization role column", () => {
  it("has an Organization role column header", () => {
    renderUsers();

    expect(
      screen.getByRole("columnheader", { name: /Organization role/ }),
    ).toBeInTheDocument();
  });

  it("shows the label of the user's organization role", () => {
    renderUsers();

    expect(
      within(rowOf("ula@acme.test")).getByRole("combobox"),
    ).toHaveTextContent("Accountant");
  });

  it("shows Not a member without a select for a user outside the organization", () => {
    renderUsers();

    const outsiderRow = rowOf("olek@elsewhere.test");
    expect(within(outsiderRow).getByText("Not a member")).toBeInTheDocument();
    expect(within(outsiderRow).queryByRole("combobox")).toBeNull();
  });

  it("offers the roles passed for the global admin, with their labels, in order", async () => {
    const user = userEvent.setup();
    renderUsers();

    await user.click(within(rowOf("ula@acme.test")).getByRole("combobox"));
    const options = await screen.findAllByRole("option");

    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Admin",
      "Member",
      "Accountant",
      "Office admin",
      "Files admin",
      "Trusted admin",
    ]);
  });

  it("choosing Files admin runs the set organization role command through the service mode action", async () => {
    mockRun.mockResolvedValue({
      success: true,
      data: { userId: "u-accountant", role: "files-admin" },
    });
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() =>
      expect(mockRun).toHaveBeenCalledWith(mockSetOrganizationRoleCommand, {
        userId: "u-accountant",
        role: "files-admin",
      }),
    );
  });

  it("shows Organization role changed after a successful change", async () => {
    mockRun.mockResolvedValue({
      success: true,
      data: { userId: "u-accountant", role: "files-admin" },
    });
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Organization role changed",
      ),
    );
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("shows no toast when the service mode dialog is cancelled", async () => {
    mockRun.mockResolvedValue(null);
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("shows the command error when the change is refused", async () => {
    mockRun.mockResolvedValue({
      success: false,
      error: "This role cannot be assigned here",
    });
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "This role cannot be assigned here",
      ),
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("never calls the command directly", async () => {
    mockRun.mockResolvedValue(null);
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    expect(mockSetOrganizationRoleCommand).not.toHaveBeenCalled();
  });

  it("shows the role label as plain text without a select when the viewer may assign no role", () => {
    renderUsers({ roles: [] });

    const accountantRow = rowOf("ula@acme.test");
    expect(within(accountantRow).queryByRole("combobox")).toBeNull();
    expect(within(accountantRow).getByText("Accountant")).toBeInTheDocument();
  });

  it("names the organization role select Organization role of the user's name in en", () => {
    renderUsers();

    expect(
      within(rowOf("ula@acme.test")).getByRole("combobox", {
        name: "Organization role of Ula",
      }),
    ).toBeInTheDocument();
  });

  it("names the organization role select Rola w organizacji: the user's name in pl", () => {
    renderUsers({ locale: "pl" });

    expect(
      within(rowOf("ula@acme.test")).getByRole("combobox", {
        name: "Rola w organizacji: Ula",
      }),
    ).toBeInTheDocument();
  });
});
