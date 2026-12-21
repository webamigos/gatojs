import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import usersEn from "../../i18n/en.json";

const { mockInviteUserCommand } = vi.hoisted(() => ({
  mockInviteUserCommand: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: mockInviteUserCommand,
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: unknown) => Base,
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { InviteUserDialog } from "../invite-user-dialog";

const GLOBAL_ADMIN: AccessContext = {
  userRole: "admin",
  orgRole: null,
  multiOrg: false,
};

function renderDialog(roles: string[]) {
  return render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
    >
      <InviteUserDialog viewer={GLOBAL_ADMIN} roles={roles} />
    </TestIntlProvider>,
  );
}

async function openRolePicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Invite user" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.click(dialog.getByRole("combobox", { name: /Organization role/ }));
  return dialog;
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

describe("InviteUserDialog role options", () => {
  it("lists the roles passed for a global admin with their labels, in order", async () => {
    const user = userEvent.setup();
    renderDialog([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);

    await openRolePicker(user);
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

  it("offers only the roles passed in", async () => {
    const user = userEvent.setup();
    renderDialog(["admin", "member"]);

    await openRolePicker(user);
    const options = await screen.findAllByRole("option");

    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Admin",
      "Member",
    ]);
  });

  it("offers Admin and Member when no roles are passed", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider
        locale="en"
        messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
      >
        <InviteUserDialog viewer={GLOBAL_ADMIN} />
      </TestIntlProvider>,
    );

    await openRolePicker(user);
    const options = await screen.findAllByRole("option");

    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Admin",
      "Member",
    ]);
  });

  it("invites with a custom role chosen in the picker", async () => {
    mockInviteUserCommand.mockResolvedValue({
      success: true,
      data: { userId: "new-1" },
    });
    const user = userEvent.setup();
    renderDialog([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);

    const dialog = await openRolePicker(user);
    await user.click(await screen.findByRole("option", { name: "Accountant" }));
    await user.type(
      dialog.getByLabelText("Name", { exact: false }),
      "Anna Nowak",
    );
    await user.type(
      dialog.getByLabelText("Email", { exact: false }),
      "anna@acme.test",
    );
    await user.click(dialog.getByRole("button", { name: "Send invitation" }));

    await waitFor(() =>
      expect(mockInviteUserCommand).toHaveBeenCalledWith({
        name: "Anna Nowak",
        email: "anna@acme.test",
        role: "accountant",
      }),
    );
  });

  it("shows the label of the chosen custom role on the picker", async () => {
    const user = userEvent.setup();
    renderDialog(["admin", "member", "accountant"]);

    const dialog = await openRolePicker(user);
    await user.click(await screen.findByRole("option", { name: "Accountant" }));

    expect(
      dialog.getByRole("combobox", { name: /Organization role/ }),
    ).toHaveTextContent("Accountant");
  });
});
