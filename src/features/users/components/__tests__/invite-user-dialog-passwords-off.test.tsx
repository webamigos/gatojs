import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import organizationsPl from "@/features/organizations/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";
import usersEn from "../../i18n/en.json";
import usersPl from "../../i18n/pl.json";

const { mockRefresh, mockInviteUserCommand, mockToast } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockInviteUserCommand: vi.fn(),
  mockToast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: mockInviteUserCommand,
}));
vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: unknown) => Base,
}));

import { InviteUserDialog } from "../invite-user-dialog";

const MESSAGES = {
  en: { ...coreEn, users: usersEn, organizations: organizationsEn },
  pl: { ...corePl, users: usersPl, organizations: organizationsPl },
};

const TEXTS = {
  en: {
    open: "Invite user",
    name: "Name",
    submit: "Send invitation",
    on: {
      description:
        "The user is added to the current organization and receives an email with a link to set their own password.",
      note: "You do not set a password yourself - the user receives an email with a link to set their own.",
      invited:
        "Invitation sent. The user received an email with a link to set a password.",
      mailFailed:
        "Invitation created, but the set-password email could not be sent. Ask the user to use password reset.",
    },
    off: {
      description:
        "The user is added to the current organization and receives an email with a link to the sign-in page.",
      note: "The user does not need a password: they sign in with a link sent to their email address.",
      invited:
        "Invitation sent. The user received an email with a link to the sign-in page.",
      mailFailed:
        "Invitation created, but the email could not be sent. The user can sign in with their email address on the sign-in page.",
    },
  },
  pl: {
    open: "Zaproś użytkownika",
    name: "Imię i nazwisko",
    submit: "Wyślij zaproszenie",
    on: {
      description:
        "Użytkownik zostanie dodany do bieżącej organizacji i dostanie mailem link do ustawienia własnego hasła.",
      note: "Hasła nie ustawiasz ręcznie - użytkownik otrzyma mailem link do ustawienia własnego hasła.",
      invited:
        "Zaproszenie wysłane. Użytkownik dostał mail z linkiem do ustawienia hasła.",
      mailFailed:
        "Zaproszenie utworzone, ale nie udało się wysłać maila z linkiem do ustawienia hasła. Poproś użytkownika o reset hasła.",
    },
    off: {
      description:
        "Użytkownik zostanie dodany do bieżącej organizacji i dostanie mailem link do strony logowania.",
      note: "Użytkownik nie potrzebuje hasła: loguje się linkiem wysyłanym na swój adres e-mail.",
      invited:
        "Zaproszenie wysłane. Użytkownik dostał mail z linkiem do strony logowania.",
      mailFailed:
        "Zaproszenie utworzone, ale nie udało się wysłać maila. Użytkownik może zalogować się swoim adresem e-mail na stronie logowania.",
    },
  },
} as const;

const CASES = [
  ["en, passwords off", "en", { passwordEnabled: false }, "off", "on"],
  ["pl, passwords off", "pl", { passwordEnabled: false }, "off", "on"],
  ["en, passwords on", "en", { passwordEnabled: true }, "on", "off"],
  ["pl, passwords on", "pl", { passwordEnabled: true }, "on", "off"],
  ["en, passwordEnabled absent", "en", {}, "on", "off"],
  ["pl, passwordEnabled absent", "pl", {}, "on", "off"],
] as const;

function renderDialog(
  locale: "en" | "pl",
  props: { passwordEnabled?: boolean },
) {
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <InviteUserDialog
        viewer={{ userRole: "admin", orgRole: "owner", multiOrg: false }}
        {...props}
      />
    </TestIntlProvider>,
  );
}

async function openDialog(locale: "en" | "pl") {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: TEXTS[locale].open }));
  return { user, dialog: within(await screen.findByRole("dialog")) };
}

async function sendInvitation(locale: "en" | "pl") {
  const { user, dialog } = await openDialog(locale);
  await user.type(
    dialog.getByLabelText(TEXTS[locale].name, { exact: false }),
    "Anna Nowak",
  );
  await user.type(
    dialog.getByLabelText("Email", { exact: false }),
    "anna@example.com",
  );
  await user.click(dialog.getByRole("button", { name: TEXTS[locale].submit }));
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockInviteUserCommand.mockResolvedValue({
    success: true,
    data: { userId: "new-1" },
  });
});

describe("InviteUserDialog texts and the password switch", () => {
  it.each(CASES)(
    "shows the description and the note: %s",
    async (_label, locale, props, shown, hidden) => {
      renderDialog(locale, props);

      const { dialog } = await openDialog(locale);

      expect(
        dialog.getByText(TEXTS[locale][shown].description),
      ).toBeInTheDocument();
      expect(dialog.getByText(TEXTS[locale][shown].note)).toBeInTheDocument();
      expect(
        dialog.queryByText(TEXTS[locale][hidden].description),
      ).not.toBeInTheDocument();
      expect(
        dialog.queryByText(TEXTS[locale][hidden].note),
      ).not.toBeInTheDocument();
    },
  );

  it.each(CASES)(
    "confirms a sent invitation: %s",
    async (_label, locale, props, shown) => {
      renderDialog(locale, props);

      await sendInvitation(locale);

      expect(mockToast.success.mock.calls).toEqual([
        [TEXTS[locale][shown].invited],
      ]);
      expect(mockToast.warning).not.toHaveBeenCalled();
    },
  );

  it.each(CASES)(
    "warns when the mail could not be sent: %s",
    async (_label, locale, props, shown) => {
      mockInviteUserCommand.mockResolvedValue({
        success: true,
        data: { userId: "new-1" },
        warning: "mail-failed",
      });
      renderDialog(locale, props);

      await sendInvitation(locale);

      expect(mockToast.warning.mock.calls).toEqual([
        [TEXTS[locale][shown].mailFailed],
      ]);
      expect(mockToast.success).not.toHaveBeenCalled();
    },
  );
});
