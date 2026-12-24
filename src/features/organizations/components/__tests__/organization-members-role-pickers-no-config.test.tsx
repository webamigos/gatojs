import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "../../i18n/en.json";

vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: vi.fn(),
      removeMember: vi.fn(),
      cancelInvitation: vi.fn(),
      updateMemberRole: vi.fn(),
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (
    await import("@/test/fixtures/organization-roles")
  ).coreModulesUnder({}),
}));

import { OrganizationMembers } from "../organization-members";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

function renderAsAdmin() {
  return render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, organizations: organizationsEn }}
    >
      <OrganizationMembers
        organizationName="Acme"
        currentUserId="admin-1"
        currentRole="admin"
        inviteRoles={["admin", "member"]}
        invitations={[]}
        filters={OLDEST_FIRST}
        result={onlyPage([
          {
            memberId: "m-admin",
            userId: "admin-1",
            name: "Ada",
            email: "admin@acme.test",
            role: "admin",
            suspended: false,
            assignableRoles: [],
          },
          {
            memberId: "m-member",
            userId: "member-1",
            name: "Max",
            email: "member@acme.test",
            role: "member",
            suspended: false,
            assignableRoles: ["admin", "member"],
          },
        ])}
      />
    </TestIntlProvider>,
  );
}

async function optionTextsOf(container: HTMLElement) {
  const user = userEvent.setup();
  await user.click(within(container).getByRole("combobox"));
  return (await screen.findAllByRole("option")).map((option) =>
    option.textContent?.trim(),
  );
}

describe("OrganizationMembers without organization roles in the config", () => {
  it("as admin offers Admin and Member for an invitation", async () => {
    renderAsAdmin();

    const form = screen.getByLabelText("Email").closest("form") as HTMLElement;
    expect(await optionTextsOf(form)).toEqual(["Admin", "Member"]);
  });

  it("as admin offers Admin and Member on a member row", async () => {
    renderAsAdmin();

    const memberRow = screen
      .getAllByText("member@acme.test")[0]
      .closest("tr") as HTMLElement;
    expect(await optionTextsOf(memberRow)).toEqual(["Admin", "Member"]);
  });
});
