import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { answerQuestion } from "@/test/confirm-dialog";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "../../i18n/pl.json";
import organizationsEn from "../../i18n/en.json";

const {
  mockInviteMember,
  mockRemoveMember,
  mockUpdateMemberRole,
  mockToastError,
} = vi.hoisted(() => ({
  mockInviteMember: vi.fn(),
  mockRemoveMember: vi.fn(),
  mockUpdateMemberRole: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: mockInviteMember,
      removeMember: mockRemoveMember,
      cancelInvitation: vi.fn(),
      updateMemberRole: mockUpdateMemberRole,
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
  toast: { success: vi.fn(), error: mockToastError },
}));

import { OrganizationMembers } from "../organization-members";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

const MEMBERS = [
  {
    memberId: "m-1",
    userId: "user-1",
    name: "Jan Kowalski",
    email: "jan@example.com",
    role: "owner",
    suspended: false,
    assignableRoles: [],
  },
  {
    memberId: "m-2",
    userId: "user-2",
    name: "Anna Nowak",
    email: "anna@example.com",
    role: "member",
    suspended: false,
    assignableRoles: ["admin", "member"],
  },
];

const PL = {
  locale: "pl",
  messages: { ...corePl, organizations: organizationsPl },
  email: "Email",
  invite: "Wyślij zaproszenie",
  remove: "Usuń",
  newRole: "Administrator",
};
const EN = {
  locale: "en",
  messages: { ...coreEn, organizations: organizationsEn },
  email: "Email",
  invite: "Send invitation",
  remove: "Remove",
  newRole: "Admin",
};

function renderMembers(locale: typeof PL) {
  return render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <OrganizationMembers
        organizationName="Firma"
        currentUserId="user-1"
        currentRole="owner"
        result={onlyPage(MEMBERS)}
        filters={OLDEST_FIRST}
        invitations={[]}
        inviteRoles={["admin", "member"]}
      />
    </TestIntlProvider>,
  );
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
});

describe("OrganizationMembers server error codes", () => {
  it("translates USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION on invite in en", async () => {
    const user = userEvent.setup({ delay: null });
    mockInviteMember.mockResolvedValue({
      data: null,
      error: {
        code: "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
        message: "User is already invited to this organization",
      },
    });
    renderMembers(EN);

    await user.type(screen.getByLabelText(EN.email), "nowa@firma.pl");
    await user.click(screen.getByText(EN.invite));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "This person has already been invited",
      ),
    );
  });

  it("shows the invite error for an unknown code on invite and never the raw text", async () => {
    const user = userEvent.setup({ delay: null });
    mockInviteMember.mockResolvedValue({
      data: null,
      error: { code: "SOMETHING_NEW", message: "Raw server text" },
    });
    renderMembers(EN);

    await user.type(screen.getByLabelText(EN.email), "nowa@firma.pl");
    await user.click(screen.getByText(EN.invite));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Could not send the invitation",
      ),
    );
    expect(JSON.stringify(mockToastError.mock.calls)).not.toContain(
      "Raw server text",
    );
  });

  it("shows the invite error for an error without a code on invite", async () => {
    const user = userEvent.setup({ delay: null });
    mockInviteMember.mockResolvedValue({
      data: null,
      error: { message: "Raw server text" },
    });
    renderMembers(PL);

    await user.type(screen.getByLabelText(PL.email), "nowa@firma.pl");
    await user.click(screen.getByText(PL.invite));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Nie udało się wysłać zaproszenia",
      ),
    );
  });

  it("translates IMPERSONATION_BLOCKED on remove in pl", async () => {
    const user = userEvent.setup({ delay: null });
    mockRemoveMember.mockResolvedValue({
      data: null,
      error: {
        code: "IMPERSONATION_BLOCKED",
        message: "This action is not available while you act as another user",
      },
    });
    renderMembers(PL);

    await user.click(screen.getByText(PL.remove));
    await answerQuestion("Usunąć Anna Nowak z organizacji?", "Usuń");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.",
      ),
    );
  });

  it("shows the generic error for an unknown code on remove and never the raw text", async () => {
    const user = userEvent.setup({ delay: null });
    mockRemoveMember.mockResolvedValue({
      data: null,
      error: { code: "SOMETHING_NEW", message: "Raw server text" },
    });
    renderMembers(EN);

    await user.click(screen.getByText(EN.remove));
    await answerQuestion("Remove Anna Nowak from the organization?", "Remove");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Something went wrong. Please try again.",
      ),
    );
    expect(JSON.stringify(mockToastError.mock.calls)).not.toContain(
      "Raw server text",
    );
  });

  it("translates YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER on role update in en", async () => {
    const user = userEvent.setup({ delay: null });
    mockUpdateMemberRole.mockResolvedValue({
      data: null,
      error: {
        code: "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
        message: "You cannot leave the organization as the only owner",
      },
    });
    renderMembers(EN);

    const row = screen.getAllByText("anna@example.com")[0].closest("tr");
    expect(row).not.toBeNull();
    await user.click(within(row as HTMLElement).getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: EN.newRole }));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "You cannot leave the organization as its only owner",
      ),
    );
    expect(mockUpdateMemberRole).toHaveBeenCalledWith({
      memberId: "m-2",
      role: "admin",
    });
  });
});
