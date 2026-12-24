import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "../../i18n/pl.json";
import organizationsEn from "../../i18n/en.json";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

const { mockResend, mockCancelInvitation, mockInvite, mockRefresh, mockToast } =
  vi.hoisted(() => ({
    mockResend: vi.fn(),
    mockCancelInvitation: vi.fn(),
    mockInvite: vi.fn(),
    mockRefresh: vi.fn(),
    mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  }));

vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: mockResend,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: mockInvite,
      removeMember: vi.fn(),
      cancelInvitation: mockCancelInvitation,
      updateMemberRole: vi.fn(),
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: mockToast }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { OrganizationMembers } from "../organization-members";

const MESSAGES = {
  en: { ...coreEn, organizations: organizationsEn },
  pl: { ...corePl, organizations: organizationsPl },
};

const BOB = {
  id: "inv-bob",
  email: "bob@example.com",
  role: "member",
  status: "pending",
  expiresAt: "2999-01-01T00:00:00.000Z",
  expired: false,
};
const CAROL = {
  id: "inv-carol",
  email: "carol@example.com",
  role: "admin",
  status: "pending",
  expiresAt: "2020-01-01T00:00:00.000Z",
  expired: true,
};

const SENT = { success: true, data: { invitationId: "inv-bob" } };

function renderMembers(
  options: {
    locale?: "en" | "pl";
    serviceMode?: boolean;
    inviteRoles?: string[];
  } = {},
) {
  const locale = options.locale ?? "en";
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ServiceModeProvider
        active={options.serviceMode ?? false}
        organizationId="org-1"
        organizationName="Acme"
      >
        <OrganizationMembers
          organizationName="Acme"
          currentUserId="user-1"
          currentRole="owner"
          result={onlyPage([])}
          filters={OLDEST_FIRST}
          invitations={[BOB, CAROL]}
          inviteRoles={options.inviteRoles ?? ["admin", "member"]}
        />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

function rowOf(email: string) {
  const row = screen.getByText(email).closest("li");
  if (row === null) {
    throw new Error(`No invitation row for ${email}`);
  }
  return within(row);
}

function resendToBob() {
  return screen.getByRole("button", { name: "Send again to bob@example.com" });
}

function cancelOfBob() {
  const button = rowOf("bob@example.com").getByText("Cancel").closest("button");
  if (button === null) {
    throw new Error("No cancel button in the row of bob@example.com");
  }
  return button;
}

function expectAnnouncedAsDisabled(button: HTMLElement) {
  expect(button).toHaveAttribute("aria-disabled", "true");
}

function expectReady(button: HTMLElement) {
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute("aria-disabled", "true");
}

function expectFocusedWhileBusy(button: HTMLElement) {
  expectAnnouncedAsDisabled(button);
  expect(button).not.toHaveAttribute("disabled");
  expect(button).toHaveFocus();
}

function answerLater(action: typeof mockResend) {
  const answer: { give: (result: unknown) => void } = { give: () => {} };
  action.mockReturnValue(
    new Promise((resolve) => {
      answer.give = resolve;
    }),
  );
  return answer;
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
  vi.resetAllMocks();
});

describe("OrganizationMembers: sending an invitation again", () => {
  it.each([
    [
      "en",
      "Send again",
      "Send again to bob@example.com",
      "Send again to carol@example.com",
      "Cancel",
    ],
    [
      "pl",
      "Wyślij ponownie",
      "Wyślij ponownie do bob@example.com",
      "Wyślij ponownie do carol@example.com",
      "Anuluj",
    ],
  ] as const)(
    "in %s every pending row has a button named with its address next to the cancel button",
    (locale, text, bobName, carolName, cancel) => {
      renderMembers({ locale });

      const bob = rowOf("bob@example.com");
      const carol = rowOf("carol@example.com");
      expect(bob.getByRole("button", { name: bobName })).toHaveTextContent(
        text,
      );
      expect(carol.getByRole("button", { name: carolName })).toHaveTextContent(
        text,
      );
      expect(bob.getByText(cancel)).toBeInTheDocument();
      expect(carol.getByText(cancel)).toBeInTheDocument();
    },
  );

  it.each([
    ["en", "Send again to bob@example.com", "Expired"],
    ["pl", "Wyślij ponownie do bob@example.com", "Wygasło"],
  ] as const)(
    "in %s only the expired row is marked as expired",
    (locale, _name, badge) => {
      renderMembers({ locale });

      expect(rowOf("carol@example.com").getByText(badge)).toBeInTheDocument();
      expect(rowOf("bob@example.com").queryByText(badge)).toBeNull();
    },
  );

  it.each([
    [
      "en",
      "Send again to bob@example.com",
      "Invitation sent again to bob@example.com",
    ],
    [
      "pl",
      "Wyślij ponownie do bob@example.com",
      "Ponownie wysłano zaproszenie do bob@example.com",
    ],
  ] as const)(
    "in %s a click sends only the id and confirms the address",
    async (locale, name, message) => {
      const user = userEvent.setup();
      mockResend.mockResolvedValue(SENT);
      renderMembers({ locale });

      await user.click(screen.getByRole("button", { name }));

      await waitFor(() =>
        expect(mockToast.success).toHaveBeenCalledWith(message),
      );
      expect(mockResend.mock.calls).toEqual([[{ invitationId: "inv-bob" }]]);
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(mockToast.error).not.toHaveBeenCalled();
      expect(mockToast.warning).not.toHaveBeenCalled();
      expect(mockInvite).not.toHaveBeenCalled();
      expect(mockCancelInvitation).not.toHaveBeenCalled();
    },
  );

  it("an expired invitation can be sent again", async () => {
    const user = userEvent.setup();
    mockResend.mockResolvedValue({
      success: true,
      data: { invitationId: "inv-carol" },
    });
    renderMembers();

    await user.click(
      screen.getByRole("button", { name: "Send again to carol@example.com" }),
    );

    await waitFor(() =>
      expect(mockToast.success).toHaveBeenCalledWith(
        "Invitation sent again to carol@example.com",
      ),
    );
    expect(mockResend.mock.calls).toEqual([[{ invitationId: "inv-carol" }]]);
  });

  it("both buttons of the row are disabled while the invitation is being sent", async () => {
    const user = userEvent.setup();
    let finish: (result: unknown) => void = () => {};
    mockResend.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderMembers();

    await user.click(resendToBob());

    await waitFor(() => expectAnnouncedAsDisabled(resendToBob()));
    expectAnnouncedAsDisabled(cancelOfBob());
    await user.click(resendToBob());
    expect(mockResend).toHaveBeenCalledTimes(1);

    finish(SENT);
    await waitFor(() => expectReady(resendToBob()));
  });

  it("a refusal shows the message of the server and no success", async () => {
    const user = userEvent.setup();
    mockResend.mockResolvedValue({
      success: false,
      code: "organizations.invitation-resend-limit",
      error: "This invitation was sent recently. Try again later.",
    });
    renderMembers();

    await user.click(resendToBob());

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(
        "This invitation was sent recently. Try again later.",
      ),
    );
    expect(mockToast.success).not.toHaveBeenCalled();
    await waitFor(() => expectReady(resendToBob()));
  });

  it.each([
    [
      "en",
      "Send again to bob@example.com",
      "The invitation was extended, but the email to bob@example.com was not sent. Try again later.",
    ],
    [
      "pl",
      "Wyślij ponownie do bob@example.com",
      "Zaproszenie przedłużono, ale wiadomość do bob@example.com nie została wysłana. Spróbuj ponownie później.",
    ],
  ] as const)(
    "in %s an unsent mail shows a warning, no success, and refreshes the date",
    async (locale, name, message) => {
      const user = userEvent.setup();
      mockResend.mockResolvedValue({ ...SENT, warning: "mail-failed" });
      renderMembers({ locale });

      await user.click(screen.getByRole("button", { name }));

      await waitFor(() =>
        expect(mockToast.warning).toHaveBeenCalledWith(message),
      );
      expect(mockToast.success).not.toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    },
  );

  it("a lost connection shows the general error and enables the button again", async () => {
    const user = userEvent.setup();
    mockResend.mockRejectedValue(new Error("Failed to fetch"));
    renderMembers();

    await user.click(resendToBob());

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(
        "Something went wrong. Please try again.",
      ),
    );
    await waitFor(() => expectReady(resendToBob()));
  });

  it("a person who cannot invite sees no button", () => {
    renderMembers({ inviteRoles: [] });

    expect(screen.queryByRole("button", { name: /Send again/ })).toBeNull();
    expect(screen.queryByText("bob@example.com")).toBeNull();
  });
});

describe("OrganizationMembers: sending an invitation again in service mode", () => {
  it("Cancel in the dialog sends nothing", async () => {
    const user = userEvent.setup();
    renderMembers({ serviceMode: true });

    await user.click(resendToBob());
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText(
        "You are changing data of organization Acme in service mode.",
      ),
    ).toBeInTheDocument();
    expect(mockResend).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expectReady(resendToBob()));
    expect(mockResend).not.toHaveBeenCalled();
    expect(mockToast.success).not.toHaveBeenCalled();
    expect(mockToast.warning).not.toHaveBeenCalled();
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("the confirmation of the active organization goes with the request", async () => {
    const user = userEvent.setup();
    mockResend.mockResolvedValue(SENT);
    renderMembers({ serviceMode: true });

    await user.click(resendToBob());
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Change" }));

    await waitFor(() =>
      expect(mockToast.success).toHaveBeenCalledWith(
        "Invitation sent again to bob@example.com",
      ),
    );
    expect(mockResend.mock.calls).toEqual([
      [
        { invitationId: "inv-bob" },
        { serviceModeConfirmed: true, organizationId: "org-1" },
      ],
    ]);
  });
});

describe("OrganizationMembers: names in an invitation row", () => {
  it.each([
    [
      "en",
      "Cancel",
      "Cancel the invitation of bob@example.com",
      "Cancel the invitation of carol@example.com",
    ],
    [
      "pl",
      "Anuluj",
      "Anuluj zaproszenie dla bob@example.com",
      "Anuluj zaproszenie dla carol@example.com",
    ],
  ] as const)(
    "in %s every cancel button shows %s and is named with its address",
    (locale, text, bobName, carolName) => {
      renderMembers({ locale });

      expect(
        rowOf("bob@example.com").getByRole("button", { name: bobName }),
      ).toHaveTextContent(text);
      expect(
        rowOf("carol@example.com").getByRole("button", { name: carolName }),
      ).toHaveTextContent(text);
    },
  );

  it("the address has a title with the full address", () => {
    renderMembers();

    expect(screen.getByText("bob@example.com")).toHaveAttribute(
      "title",
      "bob@example.com",
    );
    expect(screen.getByText("carol@example.com")).toHaveAttribute(
      "title",
      "carol@example.com",
    );
  });
});

describe("OrganizationMembers: the keyboard in an invitation row", () => {
  it.each([
    ["is sent", SENT],
    [
      "is refused",
      {
        success: false,
        code: "organizations.invitation-resend-limit",
        error: "This invitation was sent recently. Try again later.",
      },
    ],
  ])(
    "Send again keeps the focus and ignores more presses until the invitation %s",
    async (_name, result) => {
      const user = userEvent.setup();
      const answer = answerLater(mockResend);
      renderMembers();
      resendToBob().focus();

      await user.keyboard("{Enter}");
      await waitFor(() => expectFocusedWhileBusy(resendToBob()));
      await user.keyboard("{Enter}");
      await user.keyboard(" ");
      expect(mockResend).toHaveBeenCalledTimes(1);

      answer.give(result);
      await waitFor(() => expectReady(resendToBob()));
      expect(resendToBob()).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(mockResend).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ["is canceled", { data: {}, error: null }],
    ["cannot be canceled", { data: null, error: { code: "SOMETHING_NEW" } }],
  ])(
    "Cancel keeps the focus and ignores more presses until the invitation %s, while the row stays",
    async (_name, result) => {
      const user = userEvent.setup();
      const answer = answerLater(mockCancelInvitation);
      renderMembers();
      cancelOfBob().focus();

      await user.keyboard("{Enter}");
      await waitFor(() => expectFocusedWhileBusy(cancelOfBob()));
      await user.keyboard("{Enter}");
      await user.keyboard(" ");
      expect(mockCancelInvitation).toHaveBeenCalledTimes(1);

      answer.give(result);
      await waitFor(() => expectReady(cancelOfBob()));
      expect(cancelOfBob()).toHaveFocus();
      expect(mockCancelInvitation.mock.calls).toEqual([
        [{ invitationId: "inv-bob" }],
      ]);
      expect(mockResend).not.toHaveBeenCalled();
    },
  );
});
