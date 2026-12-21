import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersEn from "../../i18n/en.json";

const { mockRefresh, mockInviteUserCommand } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockInviteUserCommand: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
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

import { InviteUserDialog } from "../invite-user-dialog";

const OWNER: AccessContext = {
  userRole: "user",
  orgRole: "owner",
  multiOrg: false,
};

async function submitWithName(name: string) {
  const user = userEvent.setup();
  render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, users: usersEn, organizations: organizationsEn }}
    >
      <InviteUserDialog viewer={OWNER} roles={["admin", "member"]} />
    </TestIntlProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Invite user" }));
  const dialog = within(await screen.findByRole("dialog"));
  if (name !== "") {
    await user.click(dialog.getByLabelText("Name", { exact: false }));
    await user.paste(name);
  }
  await user.type(
    dialog.getByLabelText("Email", { exact: false }),
    "anna@example.com",
  );
  await user.click(dialog.getByRole("button", { name: "Send invitation" }));
  return dialog;
}

describe("InviteUserDialog name limit", () => {
  beforeEach(() => {
    mockInviteUserCommand.mockResolvedValue({
      success: true,
      data: { userId: "new-1" },
    });
  });

  it("shows the too-long message for a 101-character name and sends nothing", async () => {
    const dialog = await submitWithName("a".repeat(101));

    expect(
      await dialog.findByText("Use at most 100 characters for the name"),
    ).toBeInTheDocument();
    expect(dialog.queryByText("Enter a name")).not.toBeInTheDocument();
    expect(mockInviteUserCommand).not.toHaveBeenCalled();
  });

  it("still asks for a name when the name is empty", async () => {
    const dialog = await submitWithName("");

    expect(await dialog.findByText("Enter a name")).toBeInTheDocument();
    expect(
      dialog.queryByText("Use at most 100 characters for the name"),
    ).not.toBeInTheDocument();
  });
});
