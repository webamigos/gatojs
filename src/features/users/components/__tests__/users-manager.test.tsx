import { testId } from "@/test/ids";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import type { UserRole } from "@/shared/lib/auth/roles";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import { usersMessages } from "./messages";

const {
  mockImpersonateUser,
  mockStart,
  mockOverridableProps,
  mockPush,
  mockToastError,
  stableRouter,
} = vi.hoisted(() => {
  const push = vi.fn();
  const refresh = vi.fn();
  return {
    mockImpersonateUser: vi.fn(),
    mockStart: vi.fn(),
    mockOverridableProps: vi.fn(),
    mockPush: push,
    mockToastError: vi.fn(),
    stableRouter: { push, refresh },
  };
});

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
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => stableRouter,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: mockImpersonateUser } },
}));
vi.mock("../../services/commands/start-impersonation-command", () => ({
  startImpersonationCommand: mockStart,
}));
vi.mock("../../services/commands/set-organization-role-command", () => ({
  setOrganizationRoleCommand: vi.fn(),
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: mockToastError },
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (handle: string, Base: ComponentType<Record<string, unknown>>) =>
    function Overridden(props: Record<string, unknown>) {
      mockOverridableProps(handle, props);
      return <Base {...props} />;
    },
}));

import { UsersManager } from "../users-manager";

interface Viewer {
  currentUserId: string;
  currentUserRole: UserRole;
  adminImpersonation: boolean;
}

const SUPERADMIN_VIEWER: Viewer = {
  currentUserId: "admin-1",
  currentUserRole: "superadmin",
  adminImpersonation: false,
};

function makeUser(
  overrides: Partial<UserAccountListItem> = {},
): UserAccountListItem {
  return {
    id: "user-1",
    name: "Jan Kowalski",
    email: "jan@firma.pl",
    role: "user",
    emailVerified: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    suspended: false,
    banReason: null,
    banExpires: null,
    organizationRole: null,
    twoFactorEnabled: false,
    ...overrides,
  };
}

function managerElement(users: UserAccountListItem[], viewer: Viewer) {
  return (
    <TestIntlProvider locale="pl" messages={usersMessages}>
      <UsersManager
        users={users}
        currentUserId={viewer.currentUserId}
        currentUserRole={viewer.currentUserRole}
        adminImpersonation={viewer.adminImpersonation}
        impersonating={false}
        organizationId="org-1"
        currentOrgRole="member"
        multiOrg={false}
        roles={["admin", "member"]}
      />
    </TestIntlProvider>
  );
}

function renderManager(
  users: UserAccountListItem[] = [],
  viewer: Viewer = SUPERADMIN_VIEWER,
) {
  return render(managerElement(users, viewer));
}

function rowOf(email: string): HTMLElement {
  const row = screen.getByText(email).closest("tr");
  if (!row) {
    throw new Error(`Brak wiersza dla ${email}`);
  }
  return row;
}

const IMPERSONATE = { name: "Zaloguj jako" };

const USER_EMAIL = "ula@firma.pl";
const ADMIN_EMAIL = "adam@firma.pl";
const SUPERADMIN_EMAIL = "serwis@webamigos.pl";

const TARGET_EMAILS: Record<UserRole, string> = {
  user: USER_EMAIL,
  admin: ADMIN_EMAIL,
  superadmin: SUPERADMIN_EMAIL,
};

const TARGETS = [
  makeUser({ id: "target-user", name: "Ula", email: USER_EMAIL, role: "user" }),
  makeUser({
    id: "target-admin",
    name: "Adam",
    email: ADMIN_EMAIL,
    role: "admin",
  }),
  makeUser({
    id: "target-superadmin",
    name: "Sara",
    email: SUPERADMIN_EMAIL,
    role: "superadmin",
  }),
];

describe("UsersManager", () => {
  beforeEach(() => {
    mockImpersonateUser.mockResolvedValue({ error: null });
  });

  function pageHeaderOf(container: HTMLElement): HTMLElement {
    const header = container.querySelector<HTMLElement>(
      'header[data-slot="page-header"]',
    );
    if (!header) {
      throw new Error("Brak nagłówka strony");
    }
    return header;
  }

  it("renderuje tytuł jako jedyny nagłówek h1 i opis w nagłówku strony", () => {
    const { container } = renderManager();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Użytkownicy");
    const header = pageHeaderOf(container);
    expect(header).toContainElement(headings[0]);
    expect(header).toContainElement(
      screen.getByText(
        "Zarządzaj kontami użytkowników aplikacji. Widoczne tylko dla administratorów.",
      ),
    );
  });

  it("pokazuje pusty stan bez tabeli", () => {
    renderManager();
    expect(screen.getByText("Brak użytkowników.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("renderuje nagłówki kolumn i odznaki ról", () => {
    renderManager([
      makeUser({ id: "u1", role: "user" }),
      makeUser({ id: "u2", role: "admin" }),
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Email" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Rola" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Administrator")).toBeInTheDocument();
    expect(
      screen.getByText("Użytkownik", { selector: "span" }),
    ).toBeInTheDocument();
  });

  it("przycisk zaproszenia jest w nagłówku strony, nie w treści karty", () => {
    const { container } = renderManager([makeUser()]);
    const button = screen.getByRole("button", { name: "Zaproś użytkownika" });
    expect(pageHeaderOf(container)).toContainElement(button);
    expect(button.closest('[data-slot="card-content"]')).toBeNull();
  });

  it("tabela użytkowników nie jest częścią nagłówka strony", () => {
    const { container } = renderManager([makeUser()]);
    expect(pageHeaderOf(container)).not.toContainElement(
      screen.getByRole("table"),
    );
  });

  it("Zaloguj jako otwiera okno z powodem dla tego użytkownika i nie woła jeszcze komendy", async () => {
    const user = userEvent.setup();
    renderManager([makeUser({ id: testId("user-2"), name: "Ula Nowak" })]);

    await user.click(screen.getByRole("button", IMPERSONATE));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Zaloguj jako Ula Nowak"),
    ).toBeInTheDocument();
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockImpersonateUser).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("podanie powodu woła komendę startu z id użytkownika i przechodzi na stronę główną", async () => {
    mockStart.mockResolvedValue({
      success: true,
      data: { userId: testId("user-2") },
    });
    const user = userEvent.setup();
    renderManager([makeUser({ id: testId("user-2") })]);

    await user.click(screen.getByRole("button", IMPERSONATE));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByLabelText("Powód", { exact: false }));
    await user.paste("TICKET-42");
    await user.click(dialog.getByRole("button", { name: "Zaloguj" }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/"));
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0]?.[0]).toEqual({
      userId: testId("user-2"),
      reason: "TICKET-42",
    });
    expect(mockImpersonateUser).not.toHaveBeenCalled();
  });

  it("błąd komendy startu → bez nawigacji", async () => {
    mockStart.mockResolvedValue({
      success: false,
      code: "users.impersonation-no-organization",
      error: "To konto nie należy do żadnej organizacji",
    });
    const user = userEvent.setup();
    renderManager([makeUser({ id: testId("user-2") })]);

    await user.click(screen.getByRole("button", IMPERSONATE));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByLabelText("Powód", { exact: false }));
    await user.paste("TICKET-42");
    await user.click(dialog.getByRole("button", { name: "Zaloguj" }));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "To konto nie należy do żadnej organizacji",
      ),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe("UsersManager: kto widzi „Zaloguj jako”", () => {
  beforeEach(() => {
    mockImpersonateUser.mockResolvedValue({ error: null });
  });

  it.each([
    ["superadmin", false, "user"],
    ["superadmin", false, "admin"],
    ["superadmin", true, "user"],
    ["superadmin", true, "admin"],
    ["admin", true, "user"],
  ] as const)(
    "aktor %s (ADMIN_IMPERSONATION=%s) → w wierszu %s jest aktywny przycisk „Zaloguj jako”",
    (currentUserRole, adminImpersonation, targetRole) => {
      renderManager(TARGETS, {
        currentUserId: "viewer",
        currentUserRole,
        adminImpersonation,
      });

      expect(
        within(rowOf(TARGET_EMAILS[targetRole])).getByRole(
          "button",
          IMPERSONATE,
        ),
      ).toBeEnabled();
    },
  );

  it.each([
    ["superadmin", false, "superadmin"],
    ["admin", false, "user"],
    ["admin", false, "admin"],
    ["admin", false, "superadmin"],
    ["admin", true, "admin"],
    ["admin", true, "superadmin"],
  ] as const)(
    "aktor %s (ADMIN_IMPERSONATION=%s) → w wierszu %s nie ma przycisku „Zaloguj jako”",
    (currentUserRole, adminImpersonation, targetRole) => {
      renderManager(TARGETS, {
        currentUserId: "viewer",
        currentUserRole,
        adminImpersonation,
      });

      expect(
        within(rowOf(TARGET_EMAILS[targetRole])).queryByRole(
          "button",
          IMPERSONATE,
        ),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    ["superadmin", false, 2],
    ["superadmin", true, 2],
    ["admin", false, 0],
    ["admin", true, 1],
  ] as const)(
    "aktor %s (ADMIN_IMPERSONATION=%s) widzi w tabeli %s przycisków „Zaloguj jako”",
    (currentUserRole, adminImpersonation, expectedCount) => {
      renderManager(TARGETS, {
        currentUserId: "viewer",
        currentUserRole,
        adminImpersonation,
      });

      expect(screen.queryAllByRole("button", IMPERSONATE)).toHaveLength(
        expectedCount,
      );
    },
  );

  it("superadmin nie widzi „Zaloguj jako” we własnym wierszu, nawet gdy lista pokazuje go jako admina", () => {
    renderManager(
      [
        makeUser({ id: "me", email: "ja@webamigos.pl", role: "admin" }),
        makeUser({ id: "other", email: "inny@firma.pl", role: "admin" }),
      ],
      {
        currentUserId: "me",
        currentUserRole: "superadmin",
        adminImpersonation: false,
      },
    );

    expect(
      within(rowOf("ja@webamigos.pl")).queryByRole("button", IMPERSONATE),
    ).not.toBeInTheDocument();
    expect(
      within(rowOf("inny@firma.pl")).getByRole("button", IMPERSONATE),
    ).toBeEnabled();
  });

  it("admin przy ADMIN_IMPERSONATION=true nie widzi „Zaloguj jako” we własnym wierszu, nawet gdy lista pokazuje go jako użytkownika", () => {
    renderManager(
      [
        makeUser({ id: "me", email: "ja@firma.pl", role: "user" }),
        makeUser({ id: "other", email: "inny@firma.pl", role: "user" }),
      ],
      {
        currentUserId: "me",
        currentUserRole: "admin",
        adminImpersonation: true,
      },
    );

    expect(
      within(rowOf("ja@firma.pl")).queryByRole("button", IMPERSONATE),
    ).not.toBeInTheDocument();
    expect(
      within(rowOf("inny@firma.pl")).getByRole("button", IMPERSONATE),
    ).toBeEnabled();
  });

  it("przycisk „Zaloguj jako” ma podpowiedź „Zaloguj jako”", () => {
    renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "superadmin",
      adminImpersonation: false,
    });

    expect(
      within(rowOf(USER_EMAIL)).getByRole("button", IMPERSONATE),
    ).toHaveAttribute("title", "Zaloguj jako");
  });

  it("zmiana roli bieżącego użytkownika z superadmin na admin zabiera „Zaloguj jako” z wiersza admina", () => {
    const { rerender } = renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "superadmin",
      adminImpersonation: false,
    });
    expect(
      within(rowOf(ADMIN_EMAIL)).getByRole("button", IMPERSONATE),
    ).toBeEnabled();

    rerender(
      managerElement(TARGETS, {
        currentUserId: "viewer",
        currentUserRole: "admin",
        adminImpersonation: false,
      }),
    );

    expect(
      within(rowOf(ADMIN_EMAIL)).queryByRole("button", IMPERSONATE),
    ).not.toBeInTheDocument();
  });

  it("włączenie ADMIN_IMPERSONATION przy roli admin daje aktywne „Zaloguj jako” w wierszu użytkownika", () => {
    const { rerender } = renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "admin",
      adminImpersonation: false,
    });
    expect(
      within(rowOf(USER_EMAIL)).queryByRole("button", IMPERSONATE),
    ).not.toBeInTheDocument();

    rerender(
      managerElement(TARGETS, {
        currentUserId: "viewer",
        currentUserRole: "admin",
        adminImpersonation: true,
      }),
    );

    expect(
      within(rowOf(USER_EMAIL)).getByRole("button", IMPERSONATE),
    ).toBeEnabled();
  });

  it("admin przy ADMIN_IMPERSONATION=true otwiera okno z powodem dla zwykłego użytkownika", async () => {
    const user = userEvent.setup();
    renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "admin",
      adminImpersonation: true,
    });

    await user.click(
      within(rowOf(USER_EMAIL)).getByRole("button", IMPERSONATE),
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Zaloguj jako Ula")).toBeInTheDocument();
    expect(mockImpersonateUser).not.toHaveBeenCalled();
  });
});

describe("UsersManager: wiersz konta serwisowego", () => {
  it.each([[false], [true]])(
    "admin (ADMIN_IMPERSONATION=%s) nie ma żadnej akcji w wierszu superadmina",
    (adminImpersonation) => {
      renderManager(TARGETS, {
        currentUserId: "viewer",
        currentUserRole: "admin",
        adminImpersonation,
      });

      const serviceRow = rowOf(SUPERADMIN_EMAIL);
      expect(within(serviceRow).queryAllByRole("button")).toHaveLength(0);
      expect(within(serviceRow).queryAllByRole("link")).toHaveLength(0);
      expect(within(serviceRow).queryAllByRole("menuitem")).toHaveLength(0);
    },
  );

  it("superadmin w wierszu innego superadmina nie ma „Zaloguj jako”", () => {
    renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "superadmin",
      adminImpersonation: true,
    });

    expect(
      within(rowOf(SUPERADMIN_EMAIL)).queryByRole("button", IMPERSONATE),
    ).not.toBeInTheDocument();
  });

  it("wiersz superadmina ma odznakę „Serwis (Web Amigos)”, a nie „Administrator”", () => {
    renderManager(TARGETS, {
      currentUserId: "viewer",
      currentUserRole: "admin",
      adminImpersonation: false,
    });

    const serviceRow = rowOf(SUPERADMIN_EMAIL);
    expect(
      within(serviceRow).getByText("Serwis (Web Amigos)"),
    ).toBeInTheDocument();
    expect(
      within(serviceRow).queryByText("Administrator"),
    ).not.toBeInTheDocument();
    expect(
      within(rowOf(ADMIN_EMAIL)).queryByText("Serwis (Web Amigos)"),
    ).not.toBeInTheDocument();
  });
});

describe("UsersManager: widz przekazany do InviteUserDialog", () => {
  beforeEach(() => {
    mockOverridableProps.mockClear();
  });

  it("przekazuje rolę globalną, rolę w organizacji i MULTI_ORG jako viewer", () => {
    render(
      <TestIntlProvider locale="pl" messages={usersMessages}>
        <UsersManager
          users={[]}
          currentUserId="viewer"
          currentUserRole="admin"
          adminImpersonation={false}
          impersonating={false}
          organizationId="org-1"
          currentOrgRole="owner"
          multiOrg={true}
          roles={["admin", "member"]}
        />
      </TestIntlProvider>,
    );

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "admin", orgRole: "owner", multiOrg: true },
        roles: ["admin", "member"],
      },
    );
  });

  it("superadmin bez członkostwa przy MULTI_ORG=false → viewer z orgRole null", () => {
    render(
      <TestIntlProvider locale="pl" messages={usersMessages}>
        <UsersManager
          users={[]}
          currentUserId="viewer"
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

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "superadmin", orgRole: null, multiOrg: false },
        roles: ["admin", "member"],
      },
    );
  });

  it("członek organizacji przy MULTI_ORG=true → viewer z rolą member", () => {
    render(
      <TestIntlProvider locale="pl" messages={usersMessages}>
        <UsersManager
          users={[]}
          currentUserId="viewer"
          currentUserRole="user"
          adminImpersonation={false}
          impersonating={false}
          organizationId="org-1"
          currentOrgRole="member"
          multiOrg={true}
          roles={["admin", "member"]}
        />
      </TestIntlProvider>,
    );

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "user", orgRole: "member", multiOrg: true },
        roles: ["admin", "member"],
      },
    );
  });

  function inviteViewerElement(props: {
    currentUserRole: UserRole;
    currentOrgRole: "owner" | "admin" | "member" | null;
    multiOrg: boolean;
  }) {
    return (
      <TestIntlProvider locale="pl" messages={usersMessages}>
        <UsersManager
          users={[]}
          currentUserId="viewer"
          currentUserRole={props.currentUserRole}
          adminImpersonation={false}
          impersonating={false}
          organizationId="org-1"
          currentOrgRole={props.currentOrgRole}
          multiOrg={props.multiOrg}
          roles={["admin", "member"]}
        />
      </TestIntlProvider>
    );
  }

  it("zmiana roli w organizacji z member na owner po ponownym renderze trafia do viewer", () => {
    const { rerender } = render(
      inviteViewerElement({
        currentUserRole: "user",
        currentOrgRole: "member",
        multiOrg: false,
      }),
    );
    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "user", orgRole: "member", multiOrg: false },
        roles: ["admin", "member"],
      },
    );

    rerender(
      inviteViewerElement({
        currentUserRole: "user",
        currentOrgRole: "owner",
        multiOrg: false,
      }),
    );

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "user", orgRole: "owner", multiOrg: false },
        roles: ["admin", "member"],
      },
    );
  });

  it("zmiana roli globalnej z user na admin po ponownym renderze trafia do viewer", () => {
    const { rerender } = render(
      inviteViewerElement({
        currentUserRole: "user",
        currentOrgRole: "member",
        multiOrg: false,
      }),
    );

    rerender(
      inviteViewerElement({
        currentUserRole: "admin",
        currentOrgRole: "member",
        multiOrg: false,
      }),
    );

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "admin", orgRole: "member", multiOrg: false },
        roles: ["admin", "member"],
      },
    );
  });

  it("włączenie MULTI_ORG po ponownym renderze trafia do viewer", () => {
    const { rerender } = render(
      inviteViewerElement({
        currentUserRole: "user",
        currentOrgRole: "member",
        multiOrg: false,
      }),
    );

    rerender(
      inviteViewerElement({
        currentUserRole: "user",
        currentOrgRole: "member",
        multiOrg: true,
      }),
    );

    expect(mockOverridableProps).toHaveBeenLastCalledWith(
      "users.invite-dialog",
      {
        viewer: { userRole: "user", orgRole: "member", multiOrg: true },
        roles: ["admin", "member"],
      },
    );
  });
});

describe("UsersManager table layout", () => {
  it("has one Columns button, in one row with the status filters", () => {
    renderManager([makeUser()]);

    const columns = screen.getByRole("button", { name: "Kolumny" });
    const row = columns.closest('[data-slot="users-toolbar"]');
    const suspended = screen.getByRole("button", { name: "Zawieszone" });
    expect(row).toContainElement(
      screen.getByRole("button", { name: "Wszystkie" }),
    );
    expect(row).toContainElement(suspended);
    expect(row).not.toContainElement(screen.getByRole("table"));
    expect(suspended).toAppearBefore(columns);
  });

  it("hides a column and keeps it hidden after the filter changes", async () => {
    const user = userEvent.setup();
    renderManager([makeUser({ suspended: true })]);
    expect(
      screen.getByRole("columnheader", { name: "Email" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Kolumny" }));
    await user.click(await screen.findByRole("switch", { name: "Email" }));
    expect(
      screen.queryByRole("columnheader", { name: "Email" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Zawieszone" }));

    expect(
      screen.queryByRole("columnheader", { name: "Email" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Status" }),
    ).toBeInTheDocument();
  });

  it("puts the table alone in a card", () => {
    renderManager([makeUser()]);

    const card = screen.getByRole("table").closest('[data-slot="card"]');
    expect(card).toBeInTheDocument();
    expect(card).not.toContainElement(
      screen.getByRole("heading", { level: 1 }),
    );
    for (const name of ["Kolumny", "Wszystkie", "Zawieszone"]) {
      expect(card).not.toContainElement(screen.getByRole("button", { name }));
    }
  });

  it("without users has neither the Columns button nor a card", () => {
    const { container } = renderManager([]);

    expect(
      screen.queryByRole("button", { name: "Kolumny" }),
    ).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"]')).toBeNull();
  });
});
