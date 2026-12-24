import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import organizationsPl from "@/features/organizations/i18n/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { gatoConfig, mockRefresh, mockInviteUserCommand, mockToast } =
  vi.hoisted(() => ({
    gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
    mockRefresh: vi.fn(),
    mockInviteUserCommand: vi.fn(),
    mockToast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  }));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(async () => ({
    userId: "me",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "admin",
    serviceMode: false,
    impersonatedBy: null,
  })),
}));
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: vi.fn(async () => ({
    items: [
      {
        id: "u1",
        name: "Jan Kowalski",
        email: "jan@example.com",
        role: "user",
        emailVerified: true,
        organizationRole: "member",
        twoFactorEnabled: false,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        suspended: false,
        banReason: null,
        banExpires: null,
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  })),
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({ listOrganizationMembersQuery: vi.fn() }),
);
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: () => null,
}));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: vi.fn() } },
}));
vi.mock(
  "@/features/users/services/commands/start-impersonation-command",
  () => ({
    startImpersonationCommand: vi.fn(),
  }),
);
vi.mock("@/features/users/services/commands/invite-user-command", () => ({
  inviteUserCommand: mockInviteUserCommand,
}));
vi.mock("@/features/users/services/commands/ban-user-command", () => ({
  banUserCommand: vi.fn(),
}));
vi.mock("@/features/users/services/commands/unban-user-command", () => ({
  unbanUserCommand: vi.fn(),
}));
vi.mock(
  "@/features/users/services/commands/send-password-reset-command",
  () => ({
    sendPasswordResetCommand: vi.fn(),
  }),
);
vi.mock(
  "@/features/users/services/commands/revoke-user-sessions-command",
  () => ({
    revokeUserSessionsCommand: vi.fn(),
  }),
);
vi.mock("@/features/users/services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: unknown) => Base,
}));

import UsersPage from "../page";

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

const PASSWORDS_OFF = { magicLink: true, password: { enabled: false } };

const CASES = [
  ["en, passwords off", "en", PASSWORDS_OFF, "off", "on"],
  ["pl, passwords off", "pl", PASSWORDS_OFF, "off", "on"],
  ["en, no auth settings", "en", {}, "on", "off"],
  ["pl, no auth settings", "pl", {}, "on", "off"],
  ["en, magic link next to passwords", "en", { magicLink: true }, "on", "off"],
] as const;

async function renderPage(locale: "en" | "pl", auth: Record<string, unknown>) {
  gatoConfig.auth = auth;
  const page = await UsersPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({}),
  });
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      {page}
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

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  mockRefresh.mockClear();
  mockToast.success.mockClear();
  mockToast.warning.mockClear();
  mockInviteUserCommand.mockResolvedValue({
    success: true,
    data: { userId: "new-1" },
  });
});

describe("/users invite dialog and the password switch", () => {
  it.each(CASES)(
    "shows the description and the note: %s",
    async (_label, locale, auth, shown, hidden) => {
      await renderPage(locale, auth);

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
    async (_label, locale, auth, shown) => {
      await renderPage(locale, auth);

      await sendInvitation(locale);

      expect(mockToast.success.mock.calls).toEqual([
        [TEXTS[locale][shown].invited],
      ]);
      expect(mockToast.warning).not.toHaveBeenCalled();
    },
  );

  it.each(CASES)(
    "warns when the mail could not be sent: %s",
    async (_label, locale, auth, shown) => {
      mockInviteUserCommand.mockResolvedValue({
        success: true,
        data: { userId: "new-1" },
        warning: "mail-failed",
      });
      await renderPage(locale, auth);

      await sendInvitation(locale);

      expect(mockToast.warning.mock.calls).toEqual([
        [TEXTS[locale][shown].mailFailed],
      ]);
      expect(mockToast.success).not.toHaveBeenCalled();
    },
  );
});
