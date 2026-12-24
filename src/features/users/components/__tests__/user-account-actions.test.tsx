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

const { mockRefresh, mockUnban, mockReset, mockRevoke, mockBan, toastMock } =
  vi.hoisted(() => ({
    mockRefresh: vi.fn(),
    mockUnban: vi.fn(),
    mockReset: vi.fn(),
    mockRevoke: vi.fn(),
    mockBan: vi.fn(),
    toastMock: {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
    },
  }));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));
vi.mock("../../services/commands/ban-user-command", () => ({
  banUserCommand: mockBan,
}));
vi.mock("../../services/commands/unban-user-command", () => ({
  unbanUserCommand: mockUnban,
}));
vi.mock("../../services/commands/send-password-reset-command", () => ({
  sendPasswordResetCommand: mockReset,
}));
vi.mock("../../services/commands/revoke-user-sessions-command", () => ({
  revokeUserSessionsCommand: mockRevoke,
}));
vi.mock("../../services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { UserAccountActions } from "../user-account-actions";

type Viewer = (typeof SUPERADMIN_VIEWER | typeof ADMIN_VIEWER) & {
  passwordEnabled?: boolean;
};

const COPY = {
  en: {
    trigger: /^Account actions/,
    suspend: "Suspend account",
    unsuspend: "Restore access",
    reset: "Send password reset link",
    revoke: "Sign out everywhere",
    confirm: "Confirm",
    cancel: "Cancel",
    serviceTitle: "Service mode",
    serviceConfirm: "Change",
    toastUnsuspended: "Access was restored",
    toastResetSent: "The password reset link was sent",
    toastResetMailFailed:
      "The link was created, but the email could not be sent",
    toastRevoked: "The user was signed out everywhere",
    toastActionError: "The action failed",
  },
  pl: {
    trigger: /^Akcje konta/,
    suspend: "Zawieś konto",
    unsuspend: "Przywróć dostęp",
    reset: "Wyślij link do resetu hasła",
    revoke: "Wyloguj ze wszystkich urządzeń",
    confirm: "Potwierdź",
    cancel: "Anuluj",
    serviceTitle: "Tryb serwisowy",
    serviceConfirm: "Zmień",
    toastUnsuspended: "Dostęp został przywrócony",
    toastResetSent: "Link do resetu hasła został wysłany",
    toastResetMailFailed:
      "Link został utworzony, ale nie udało się wysłać e-maila",
    toastRevoked: "Użytkownik został wylogowany ze wszystkich urządzeń",
    toastActionError: "Nie udało się wykonać akcji",
  },
};

function renderActions(
  locale: SuspensionLocale,
  options: {
    user?: UserAccountListItem;
    viewer?: Viewer;
    serviceMode?: boolean;
  } = {},
) {
  const {
    user = ACTIVE_USER,
    viewer = SUPERADMIN_VIEWER,
    serviceMode,
  } = options;
  return render(
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <ServiceModeProvider
        active={serviceMode ?? false}
        organizationId="org-7"
        organizationName="Acme"
      >
        <UserAccountActions user={user} viewer={viewer} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

async function openMenu(locale: SuspensionLocale) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: COPY[locale].trigger }));
  return user;
}

async function pickItem(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(await screen.findByRole("menuitem", { name }));
}

async function confirmAlert(
  user: ReturnType<typeof userEvent.setup>,
  locale: SuspensionLocale,
) {
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: COPY[locale].confirm }),
  );
}

async function findServiceDialog(locale: SuspensionLocale) {
  const heading = await screen.findByText(COPY[locale].serviceTitle);
  const dialog = heading.closest('[role="alertdialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("no service mode dialog");
  }
  return within(dialog);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUnban.mockResolvedValue({ success: true, data: { userId: "u1" } });
  mockReset.mockResolvedValue({ success: true, data: { userId: "u1" } });
  mockRevoke.mockResolvedValue({ success: true, data: { userId: "u1" } });
});

describe("UserAccountActions menu name", () => {
  it.each([
    ["en", "Account actions: Jan Kowalski"],
    ["pl", "Akcje konta: Jan Kowalski"],
  ] as const)("in %s the menu button is named %s", (locale, name) => {
    renderActions(locale);

    expect(screen.getByRole("button", { name })).toBeEnabled();
  });
});

describe("UserAccountActions menu visibility", () => {
  it("shows no menu for any viewer on their own row", () => {
    renderActions("en", { user: { ...ACTIVE_USER, id: "me" } });
    expect(
      screen.queryByRole("button", { name: /^Account actions/ }),
    ).toBeNull();
  });

  it("shows no menu for an admin viewer on a superadmin row", () => {
    renderActions("en", {
      user: { ...ACTIVE_USER, role: "superadmin" },
      viewer: ADMIN_VIEWER,
    });
    expect(
      screen.queryByRole("button", { name: /^Account actions/ }),
    ).toBeNull();
  });

  it("shows the menu for a superadmin viewer on a superadmin row", () => {
    renderActions("en", { user: { ...ACTIVE_USER, role: "superadmin" } });
    expect(
      screen.getByRole("button", { name: /^Account actions/ }),
    ).toBeInTheDocument();
  });

  it("shows the menu for an admin viewer on a regular user row", () => {
    renderActions("en", { viewer: ADMIN_VIEWER });
    expect(
      screen.getByRole("button", { name: /^Account actions/ }),
    ).toBeInTheDocument();
  });

  it.each(LOCALES)(
    "lists the three entries for an active user in %s",
    async (locale) => {
      renderActions(locale);
      await openMenu(locale);
      const c = COPY[locale];
      expect(
        await screen.findByRole("menuitem", { name: c.suspend }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: c.reset }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("menuitem", { name: c.revoke }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("menuitem", { name: c.unsuspend })).toBeNull();
    },
  );

  it.each(LOCALES)(
    "replaces suspend with restore for a suspended user in %s",
    async (locale) => {
      renderActions(locale, { user: { ...ACTIVE_USER, suspended: true } });
      await openMenu(locale);
      const c = COPY[locale];
      expect(
        await screen.findByRole("menuitem", { name: c.unsuspend }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("menuitem", { name: c.suspend })).toBeNull();
    },
  );
});

describe("UserAccountActions with the password switch", () => {
  async function menuItems(): Promise<(string | null)[]> {
    await screen.findByRole("menu");
    return screen.getAllByRole("menuitem").map((item) => item.textContent);
  }

  it.each([
    ["en", ["Suspend account", "Sign out everywhere"]],
    ["pl", ["Zawieś konto", "Wyloguj ze wszystkich urządzeń"]],
  ] as const)(
    "passwords off: an active user's menu has no password reset item in %s",
    async (locale, items) => {
      renderActions(locale, {
        viewer: { ...ADMIN_VIEWER, passwordEnabled: false },
      });
      await openMenu(locale);
      expect(await menuItems()).toEqual(items);
    },
  );

  it("passwords off: a suspended user's menu keeps restore and sign out", async () => {
    renderActions("en", {
      user: { ...ACTIVE_USER, suspended: true },
      viewer: { ...SUPERADMIN_VIEWER, passwordEnabled: false },
    });
    await openMenu("en");
    expect(await menuItems()).toEqual([
      "Restore access",
      "Sign out everywhere",
    ]);
  });

  it.each([
    ["on", { ...ADMIN_VIEWER, passwordEnabled: true }],
    ["not stated", ADMIN_VIEWER],
  ])("passwords %s: the menu has all three items", async (_label, viewer) => {
    renderActions("en", { viewer });
    await openMenu("en");
    expect(await menuItems()).toEqual([
      "Suspend account",
      "Send password reset link",
      "Sign out everywhere",
    ]);
  });
});

describe("UserAccountActions commands", () => {
  it.each(LOCALES)(
    "unsuspend confirm calls the command with the user id and toasts in %s",
    async (locale) => {
      renderActions(locale, { user: { ...ACTIVE_USER, suspended: true } });
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].unsuspend);
      expect(mockUnban).not.toHaveBeenCalled();
      await confirmAlert(user, locale);
      await waitFor(() => expect(mockUnban).toHaveBeenCalledTimes(1));
      expect(mockUnban).toHaveBeenCalledWith({ userId: "u1" });
      expect(toastMock.success).toHaveBeenCalledWith(
        COPY[locale].toastUnsuspended,
      );
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    },
  );

  it.each(LOCALES)(
    "send reset confirm calls the command and toasts in %s",
    async (locale) => {
      renderActions(locale);
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].reset);
      await confirmAlert(user, locale);
      await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
      expect(mockReset).toHaveBeenCalledWith({ userId: "u1" });
      expect(toastMock.success).toHaveBeenCalledWith(
        COPY[locale].toastResetSent,
      );
    },
  );

  it.each(LOCALES)(
    "send reset with mail-failed warning shows the warning toast in %s",
    async (locale) => {
      mockReset.mockResolvedValue({
        success: true,
        data: { userId: "u1" },
        warning: "mail-failed",
      });
      renderActions(locale);
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].reset);
      await confirmAlert(user, locale);
      await waitFor(() =>
        expect(toastMock.warning).toHaveBeenCalledWith(
          COPY[locale].toastResetMailFailed,
        ),
      );
      expect(toastMock.success).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "revoke confirm calls the command and toasts in %s",
    async (locale) => {
      renderActions(locale);
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].revoke);
      await confirmAlert(user, locale);
      await waitFor(() => expect(mockRevoke).toHaveBeenCalledTimes(1));
      expect(mockRevoke).toHaveBeenCalledWith({ userId: "u1" });
      expect(toastMock.success).toHaveBeenCalledWith(COPY[locale].toastRevoked);
    },
  );

  it("cancelling a confirm calls no command", async () => {
    renderActions("en");
    const user = await openMenu("en");
    await pickItem(user, "Sign out everywhere");
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it.each(LOCALES)(
    "a failed result with text shows that text unchanged in %s",
    async (locale) => {
      mockRevoke.mockResolvedValue({
        success: false,
        error: "Some server text",
      });
      renderActions(locale);
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].revoke);
      await confirmAlert(user, locale);
      await waitFor(() =>
        expect(toastMock.error).toHaveBeenCalledWith("Some server text"),
      );
      expect(mockRefresh).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "a failed result with no text shows the generic action error in %s",
    async (locale) => {
      mockRevoke.mockResolvedValue({ success: false });
      renderActions(locale);
      const user = await openMenu(locale);
      await pickItem(user, COPY[locale].revoke);
      await confirmAlert(user, locale);
      await waitFor(() =>
        expect(toastMock.error).toHaveBeenCalledWith(
          COPY[locale].toastActionError,
        ),
      );
    },
  );
});

describe("UserAccountActions in service mode", () => {
  it("asks for service mode confirmation before the command and passes it on confirm", async () => {
    renderActions("en", { serviceMode: true });
    const user = await openMenu("en");
    await pickItem(user, "Sign out everywhere");
    await confirmAlert(user, "en");
    const service = await findServiceDialog("en");
    expect(mockRevoke).not.toHaveBeenCalled();
    await user.click(service.getByRole("button", { name: "Change" }));
    await waitFor(() => expect(mockRevoke).toHaveBeenCalledTimes(1));
    expect(mockRevoke).toHaveBeenCalledWith(
      { userId: "u1" },
      { serviceModeConfirmed: true, organizationId: "org-7" },
    );
  });

  it("cancelling the service mode dialog calls no command, toasts nothing and does not refresh", async () => {
    renderActions("en", {
      serviceMode: true,
      user: { ...ACTIVE_USER, suspended: true },
    });
    const user = await openMenu("en");
    await pickItem(user, "Restore access");
    await confirmAlert(user, "en");
    const service = await findServiceDialog("en");
    await user.click(service.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Service mode")).toBeNull());
    expect(mockUnban).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

describe("UserAccountActions suspend dialog and confirm lifecycle", () => {
  it.each(LOCALES)(
    "choosing suspend opens the suspend dialog without a confirm in %s",
    async (locale) => {
      renderActions(locale);
      const user = await openMenu(locale);
      expect(screen.queryByRole("dialog")).toBeNull();
      await pickItem(user, COPY[locale].suspend);
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent(
        locale === "en" ? "Suspend Jan Kowalski" : "Zawieś konto: Jan Kowalski",
      );
      expect(screen.queryByRole("alertdialog")).toBeNull();
    },
  );

  it("pressing Escape closes the suspend dialog", async () => {
    renderActions("en");
    const user = await openMenu("en");
    await pickItem(user, "Suspend account");
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mockBan).not.toHaveBeenCalled();
  });

  it("choosing a confirmed action opens its confirm and confirming closes it at once", async () => {
    mockRevoke.mockReturnValue(new Promise(() => undefined));
    renderActions("en");
    const user = await openMenu("en");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await pickItem(user, "Sign out everywhere");
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Sign Jan Kowalski out everywhere?",
    );
    await confirmAlert(user, "en");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mockRevoke).toHaveBeenCalledTimes(1);
  });
});

describe("UserAccountActions confirm dismissal", () => {
  it("pressing Escape closes the confirm without calling the command", async () => {
    renderActions("en");
    const user = await openMenu("en");
    await pickItem(user, "Sign out everywhere");
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mockRevoke).not.toHaveBeenCalled();
  });
});
