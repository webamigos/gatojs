import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import {
  ACTIVE_USER,
  LOCALES,
  suspensionMessages,
  type SuspensionLocale,
} from "./suspension-messages";

vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: vi.fn() } },
}));
vi.mock("../../services/commands/start-impersonation-command", () => ({
  startImpersonationCommand: vi.fn(),
}));
vi.mock("../../services/commands/set-organization-role-command", () => ({
  setOrganizationRoleCommand: vi.fn(),
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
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
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: unknown) => Base,
}));

import { UsersManager } from "../users-manager";

const COPY = {
  en: {
    status: "Status",
    active: "Active",
    suspended: "Suspended",
    all: "All",
    signIn: "Sign in as",
    actions: "Account actions",
    created: "Created",
  },
  pl: {
    status: "Status",
    active: "Aktywne",
    suspended: "Zawieszone",
    all: "Wszystkie",
    signIn: "Zaloguj jako",
    actions: "Akcje konta",
    created: "Utworzono",
  },
};

const ALICE: UserAccountListItem = {
  ...ACTIVE_USER,
  id: "u-a",
  name: "Alice",
  email: "alice@firma.pl",
};
const BOB: UserAccountListItem = {
  ...ACTIVE_USER,
  id: "u-b",
  name: "Bob",
  email: "bob@firma.pl",
  suspended: true,
  banReason: "spam",
};
const CARL: UserAccountListItem = {
  ...ACTIVE_USER,
  id: "u-c",
  name: "Carl",
  email: "carl@firma.pl",
};

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function renderManager(
  locale: SuspensionLocale,
  users: UserAccountListItem[] = [ALICE, BOB, CARL],
) {
  return render(
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <UsersManager
        users={users}
        currentUserId="me"
        currentUserRole="superadmin"
        adminImpersonation={false}
        impersonating={false}
        organizationId="org-1"
        currentOrgRole={null}
        multiOrg={false}
        roles={["admin", "member"]}
      />
    </TestIntlProvider>,
  );
}

function bodyRows(): HTMLElement[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row as HTMLElement);
}

function emailsInOrder(): string[] {
  return bodyRows().map((row) => {
    const cell = within(row)
      .getAllByRole("cell")
      .find((candidate) =>
        /^[^@\s]+@firma\.pl$/.test(candidate.textContent ?? ""),
      );
    return cell?.textContent ?? "";
  });
}

describe("UsersManager suspension UI", () => {
  it.each(LOCALES)(
    "shows a Status column header and a badge per row in %s",
    (locale) => {
      renderManager(locale);
      const c = COPY[locale];
      expect(
        screen.getByRole("columnheader", { name: new RegExp(c.status) }),
      ).toBeInTheDocument();
      const bobRow = screen
        .getByText("bob@firma.pl")
        .closest("tr") as HTMLElement;
      const aliceRow = screen
        .getByText("alice@firma.pl")
        .closest("tr") as HTMLElement;
      expect(within(bobRow).getByText(c.suspended)).toBeInTheDocument();
      expect(within(aliceRow).getByText(c.active)).toBeInTheDocument();
    },
  );

  it("places the Status column right after Role", () => {
    renderManager("en");
    const headers = screen
      .getAllByRole("columnheader")
      .map((header) => header.textContent ?? "");
    const role = headers.findIndex((text) => text.includes("Role"));
    expect(headers[role + 1]).toContain("Status");
  });

  it("hides Sign in as on a suspended row only", () => {
    renderManager("en");
    const bobRow = screen
      .getByText("bob@firma.pl")
      .closest("tr") as HTMLElement;
    const aliceRow = screen
      .getByText("alice@firma.pl")
      .closest("tr") as HTMLElement;
    expect(
      within(bobRow).queryByRole("button", { name: "Sign in as" }),
    ).toBeNull();
    expect(
      within(aliceRow).getByRole("button", { name: "Sign in as" }),
    ).toBeInTheDocument();
  });

  it("renders the actions menu trigger on every row", () => {
    renderManager("en");
    expect(
      screen.getAllByRole("button", { name: "Account actions" }),
    ).toHaveLength(3);
  });

  it.each(LOCALES)(
    "filter Suspended leaves only suspended rows and All restores them in %s",
    async (locale) => {
      const user = userEvent.setup();
      renderManager(locale);
      const c = COPY[locale];
      await user.click(screen.getByRole("button", { name: c.suspended }));
      expect(emailsInOrder()).toEqual(["bob@firma.pl"]);
      await user.click(screen.getByRole("button", { name: c.all }));
      expect(emailsInOrder()).toEqual([
        "alice@firma.pl",
        "bob@firma.pl",
        "carl@firma.pl",
      ]);
    },
  );

  it("sorts suspended rows last on ascending status and first on descending", async () => {
    const user = userEvent.setup();
    renderManager("en", [BOB, ALICE, CARL]);
    const header = screen.getByRole("columnheader", { name: /Status/ });
    await user.click(within(header).getByRole("button"));
    expect(emailsInOrder()).toEqual([
      "alice@firma.pl",
      "carl@firma.pl",
      "bob@firma.pl",
    ]);
    await user.click(within(header).getByRole("button"));
    expect(emailsInOrder()[0]).toBe("bob@firma.pl");
  });
});

describe("UsersManager status filter state", () => {
  it.each(LOCALES)(
    "All is pressed first and Suspended becomes pressed after a click in %s",
    async (locale) => {
      const user = userEvent.setup();
      renderManager(locale);
      const c = COPY[locale];
      const all = screen.getByRole("button", { name: c.all });
      const suspended = screen.getByRole("button", { name: c.suspended });
      expect(all).toHaveAttribute("aria-pressed", "true");
      expect(suspended).toHaveAttribute("aria-pressed", "false");
      await user.click(suspended);
      expect(suspended).toHaveAttribute("aria-pressed", "true");
      expect(all).toHaveAttribute("aria-pressed", "false");
    },
  );
});
