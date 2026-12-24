import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import {
  ACTIVE_USER,
  ADMIN_VIEWER,
  LOCALES,
  SUPERADMIN_VIEWER,
  suspensionMessages,
  type SuspensionLocale,
} from "./suspension-messages";

const { mockRefresh, mockResetTwoFactor, toastMock } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockResetTwoFactor: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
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
  resetTwoFactorCommand: mockResetTwoFactor,
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { UserAccountActions } from "../user-account-actions";
import type { UserAccountViewer } from "../user-account-columns";

const COPY = {
  en: {
    trigger: /^Account actions/,
    item: "Reset two-factor authentication",
    title: "Reset two-factor authentication for Jan Kowalski?",
    hint: "First confirm this person's identity outside the app. All their sessions will end.",
    confirm: "Confirm",
    toast: "Two-factor authentication was reset",
    mailFailed: "It was reset, but the email to the user could not be sent",
  },
  pl: {
    trigger: /^Akcje konta/,
    item: "Zresetuj uwierzytelnianie dwuskładnikowe",
    title:
      "Zresetować uwierzytelnianie dwuskładnikowe użytkownika Jan Kowalski?",
    hint: "Najpierw potwierdź tożsamość tej osoby poza aplikacją. Wszystkie jej sesje zostaną zakończone.",
    confirm: "Potwierdź",
    toast: "Uwierzytelnianie dwuskładnikowe zostało zresetowane",
    mailFailed:
      "Zresetowano, ale nie udało się wysłać wiadomości do użytkownika",
  },
};

const PROTECTED_USER: UserAccountListItem = {
  ...ACTIVE_USER,
  twoFactorEnabled: true,
};
const VIEWER: UserAccountViewer = { ...ADMIN_VIEWER, twoFactorEnabled: true };

function renderActions(
  options: {
    locale?: SuspensionLocale;
    user?: UserAccountListItem;
    viewer?: UserAccountViewer;
    serviceMode?: boolean;
  } = {},
) {
  const {
    locale = "en",
    user = PROTECTED_USER,
    viewer = VIEWER,
    serviceMode = false,
  } = options;
  render(
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-7"
        organizationName="Acme"
      >
        <UserAccountActions user={user} viewer={viewer} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

async function openMenu(locale: SuspensionLocale = "en") {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: COPY[locale].trigger }));
  await screen.findByRole("menu");
  return user;
}

function menuItems(): (string | null)[] {
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

async function openDialog(locale: SuspensionLocale = "en") {
  const user = await openMenu(locale);
  await user.click(screen.getByRole("menuitem", { name: COPY[locale].item }));
  const dialog = await screen.findByRole("alertdialog");
  return { user, dialog };
}

async function confirmReset(locale: SuspensionLocale = "en") {
  const { user, dialog } = await openDialog(locale);
  await user.click(
    within(dialog).getByRole("button", { name: COPY[locale].confirm }),
  );
  return user;
}

async function findServiceDialog() {
  const heading = await screen.findByText("Service mode");
  const dialog = heading.closest('[role="alertdialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("no service mode dialog");
  }
  return within(dialog);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResetTwoFactor.mockResolvedValue({
    success: true,
    data: { userId: "u1" },
  });
});

describe("the two-factor reset in the account menu", () => {
  it("is the last item for a user with the factor", async () => {
    renderActions();
    await openMenu();

    expect(menuItems()).toEqual([
      "Suspend account",
      "Send password reset link",
      "Sign out everywhere",
      "Reset two-factor authentication",
    ]);
  });

  it("is there for a suspended user too", async () => {
    renderActions({ user: { ...PROTECTED_USER, suspended: true } });
    await openMenu();

    expect(menuItems()).toContain("Reset two-factor authentication");
  });

  it("is there for a superadmin on another superadmin", async () => {
    renderActions({
      user: { ...PROTECTED_USER, role: "superadmin" },
      viewer: { ...SUPERADMIN_VIEWER, twoFactorEnabled: true },
    });
    await openMenu();

    expect(menuItems()).toContain("Reset two-factor authentication");
  });

  it.each([
    [
      "the setting is off",
      PROTECTED_USER,
      { ...ADMIN_VIEWER, twoFactorEnabled: false },
    ],
    ["the setting is not stated", PROTECTED_USER, ADMIN_VIEWER],
    [
      "the user has no factor",
      { ...ACTIVE_USER, twoFactorEnabled: false },
      VIEWER,
    ],
  ])("is not there when %s", async (_reason, user, viewer) => {
    renderActions({ user, viewer });
    await openMenu();

    expect(menuItems()).toEqual([
      "Suspend account",
      "Send password reset link",
      "Sign out everywhere",
    ]);
  });

  it.each([
    ["an admin on a superadmin", { role: "superadmin" as const }],
    ["the viewer's own row", { id: "me" }],
  ])("no menu at all for %s", (_reason, change) => {
    renderActions({ user: { ...PROTECTED_USER, ...change } });

    expect(
      screen.queryByRole("button", { name: /^Account actions/ }),
    ).toBeNull();
  });
});

describe("the two-factor reset dialog", () => {
  it.each(LOCALES)(
    "names the person and shows the hint about their identity in %s",
    async (locale) => {
      renderActions({ locale });

      const { dialog } = await openDialog(locale);

      expect(
        within(dialog).getByRole("heading", { name: COPY[locale].title }),
      ).toBeInTheDocument();
      const hint = within(dialog).getByText(COPY[locale].hint);
      expect(hint.closest(".sr-only")).toBeNull();
      expect(mockResetTwoFactor).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["first", 0, "anna.first@example.com", "anna.second@example.com"],
    ["second", 1, "anna.second@example.com", "anna.first@example.com"],
  ])(
    "shows the email of the %s of two people with the same name, next to the hint",
    async (_which, row, email, otherEmail) => {
      const viewer = userEvent.setup();
      render(
        <TestIntlProvider locale="en" messages={suspensionMessages.en}>
          <ServiceModeProvider
            active={false}
            organizationId="org-7"
            organizationName="Acme"
          >
            <UserAccountActions
              user={{
                ...PROTECTED_USER,
                id: "u1",
                name: "Anna Nowak",
                email: "anna.first@example.com",
              }}
              viewer={VIEWER}
            />
            <UserAccountActions
              user={{
                ...PROTECTED_USER,
                id: "u2",
                name: "Anna Nowak",
                email: "anna.second@example.com",
              }}
              viewer={VIEWER}
            />
          </ServiceModeProvider>
        </TestIntlProvider>,
      );
      await viewer.click(
        screen.getAllByRole("button", { name: /^Account actions/ })[row],
      );
      await viewer.click(
        await screen.findByRole("menuitem", {
          name: "Reset two-factor authentication",
        }),
      );

      const dialog = await screen.findByRole("alertdialog");

      const hint = within(dialog).getByText(COPY.en.hint);
      expect(hint.closest(".sr-only")).toBeNull();
      const shownEmail = within(dialog).getByText(email, { exact: false });
      expect(shownEmail.closest(".sr-only")).toBeNull();
      expect(shownEmail).toBeVisible();
      expect(dialog).not.toHaveTextContent(otherEmail);
    },
  );

  it.each([
    ["Send password reset link", false],
    ["Sign out everywhere", false],
    ["Restore access", true],
  ])(
    "the dialog of %s keeps the email for screen readers only",
    async (item, suspended) => {
      renderActions({ user: { ...PROTECTED_USER, suspended } });
      const user = await openMenu();
      await user.click(screen.getByRole("menuitem", { name: item }));

      const dialog = await screen.findByRole("alertdialog");

      expect(
        within(dialog).getByText("jan@firma.pl").closest(".sr-only"),
      ).not.toBeNull();
    },
  );

  it("the dialog of another action does not show the hint", async () => {
    renderActions();
    const user = await openMenu();
    await user.click(
      screen.getByRole("menuitem", { name: "Sign out everywhere" }),
    );

    const dialog = await screen.findByRole("alertdialog");

    expect(within(dialog).queryByText(COPY.en.hint)).toBeNull();
  });

  it.each(LOCALES)(
    "confirming resets the user, says so and refreshes in %s",
    async (locale) => {
      renderActions({ locale });

      await confirmReset(locale);

      await waitFor(() =>
        expect(toastMock.success).toHaveBeenCalledWith(COPY[locale].toast),
      );
      expect(mockResetTwoFactor).toHaveBeenCalledTimes(1);
      expect(mockResetTwoFactor).toHaveBeenCalledWith({ userId: "u1" });
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    },
  );

  it.each(LOCALES)(
    "a mail that was not sent gives its own warning in %s",
    async (locale) => {
      mockResetTwoFactor.mockResolvedValue({
        success: true,
        data: { userId: "u1" },
        warning: "mail-failed",
      });
      renderActions({ locale });

      await confirmReset(locale);

      await waitFor(() =>
        expect(toastMock.warning).toHaveBeenCalledWith(COPY[locale].mailFailed),
      );
      expect(toastMock.warning).toHaveBeenCalledTimes(1);
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    },
  );

  it("a refusal shows its text and does not refresh", async () => {
    mockResetTwoFactor.mockResolvedValue({
      success: false,
      error: "Two-factor authentication is not on for this account",
    });
    renderActions();

    await confirmReset();

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Two-factor authentication is not on for this account",
      ),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("cancelling resets nobody", async () => {
    renderActions();
    const { user, dialog } = await openDialog();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mockResetTwoFactor).not.toHaveBeenCalled();
  });
});

describe("the two-factor reset in service mode", () => {
  it("asks for the service mode confirmation and passes it on", async () => {
    renderActions({ serviceMode: true });
    const user = await confirmReset();

    const service = await findServiceDialog();
    expect(mockResetTwoFactor).not.toHaveBeenCalled();
    await user.click(service.getByRole("button", { name: "Change" }));

    await waitFor(() => expect(mockResetTwoFactor).toHaveBeenCalledTimes(1));
    expect(mockResetTwoFactor).toHaveBeenCalledWith(
      { userId: "u1" },
      { serviceModeConfirmed: true, organizationId: "org-7" },
    );
  });

  it("cancelling the confirmation resets nobody", async () => {
    renderActions({ serviceMode: true });
    const user = await confirmReset();

    const service = await findServiceDialog();
    await user.click(service.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByText("Service mode")).toBeNull());
    expect(mockResetTwoFactor).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });
});
