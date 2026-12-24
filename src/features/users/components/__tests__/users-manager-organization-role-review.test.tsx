import type { ComponentType } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "../../i18n/en.json";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";

const {
  mockRun,
  mockRefresh,
  mockSetOrganizationRoleCommand,
  mockToastSuccess,
  mockToastError,
} = vi.hoisted(() => ({
  mockRun: vi.fn(),
  mockRefresh: vi.fn(),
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
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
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
const OWNER_O = account({
  id: "u-owner",
  name: "Ola",
  email: "ola@acme.test",
  organizationRole: "owner",
});
const OWNER_AND_ADMIN_P = account({
  id: "u-owner-admin",
  name: "Piotr",
  email: "piotr@acme.test",
  organizationRole: "owner,admin",
});

function renderUsers(input: { impersonating?: boolean } = {}) {
  return render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
    >
      <UsersManager
        result={onlyPage([ACCOUNTANT_U, OWNER_O, OWNER_AND_ADMIN_P])}
        filters={NEWEST_FIRST}
        currentUserId="admin-1"
        currentUserRole="admin"
        adminImpersonation={false}
        organizationId="org-1"
        currentOrgRole={null}
        multiOrg={false}
        impersonating={input.impersonating ?? false}
        roles={GLOBAL_ADMIN_ROLES}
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

function accountantCombobox(): HTMLElement {
  return within(rowOf("ula@acme.test")).getByRole("combobox");
}

async function chooseRole(label: string) {
  const user = userEvent.setup();
  await user.click(accountantCombobox());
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
  vi.clearAllMocks();
  mockRun.mockReset();
});

describe("UsersManager organization role column, owner rows", () => {
  it("shows Owner as text without a select for an owner", () => {
    renderUsers();

    const ownerRow = rowOf("ola@acme.test");
    expect(within(ownerRow).getByText("Owner")).toBeInTheDocument();
    expect(within(ownerRow).queryByRole("combobox")).toBeNull();
  });

  it("shows Owner as text without a select for a member stored as owner,admin", () => {
    renderUsers();

    const ownerRow = rowOf("piotr@acme.test");
    expect(within(ownerRow).getByText("Owner")).toBeInTheDocument();
    expect(within(ownerRow).queryByRole("combobox")).toBeNull();
  });
});

describe("UsersManager organization role column while impersonating", () => {
  it("disables the role select of the accountant row", () => {
    renderUsers({ impersonating: true });

    expect(accountantCombobox()).toBeDisabled();
  });

  it("keeps the role select enabled outside impersonation", () => {
    renderUsers();

    expect(accountantCombobox()).toBeEnabled();
  });
});

describe("UsersManager organization role change refresh", () => {
  it("refreshes the page once after a successful change", async () => {
    mockRun.mockResolvedValue({
      success: true,
      data: { userId: "u-accountant", role: "files-admin" },
    });
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  });

  it("does not refresh when the service mode dialog is cancelled", async () => {
    mockRun.mockResolvedValue(null);
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(accountantCombobox()).toBeEnabled());
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("does not refresh when the change is refused", async () => {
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
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

describe("UsersManager organization role change in progress", () => {
  it("disables the role select until the change settles", async () => {
    let settle: (value: unknown) => void = () => {};
    mockRun.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    renderUsers();

    await chooseRole("Files admin");

    await waitFor(() => expect(accountantCombobox()).toBeDisabled());
    settle(null);
    await waitFor(() => expect(accountantCombobox()).toBeEnabled());
  });
});
