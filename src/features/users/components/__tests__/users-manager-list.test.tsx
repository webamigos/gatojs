import type { ComponentType } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { testId } from "@/test/ids";
import { TestIntlProvider } from "@/test/intl";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { showOn, type ScreenWidth } from "@/test/screen-width";
import { isBusy, isDimmed, slowPages } from "@/test/slow-pages";
import type { PaginatedResult } from "@/shared/types/common";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import type { UserListFilters } from "../../contracts/user-list.schemas";
import { ACTIVE_USER, suspensionMessages } from "./suspension-messages";
import { NEWEST_FIRST, onlyPage } from "./users-page-fixture";

const {
  stableRouter,
  currentSearch,
  mockBanUser,
  mockUnbanUser,
  mockRevokeSessions,
  mockSetOrganizationRole,
} = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "", params: new URLSearchParams() },
  mockBanUser: vi.fn(),
  mockUnbanUser: vi.fn(),
  mockRevokeSessions: vi.fn(),
  mockSetOrganizationRole: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (currentSearch.params.toString() !== currentSearch.value) {
      currentSearch.params = new URLSearchParams(currentSearch.value);
    }
    return currentSearch.params;
  },
}));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModuleSlots: [],
}));
vi.mock("@/shared/lib/modules/overridable", () => ({
  overridable: (_handle: string, Base: ComponentType) => Base,
}));
vi.mock("../../services/commands/ban-user-command", () => ({
  banUserCommand: mockBanUser,
}));
vi.mock("../../services/commands/unban-user-command", () => ({
  unbanUserCommand: mockUnbanUser,
}));
vi.mock("../../services/commands/send-password-reset-command", () => ({
  sendPasswordResetCommand: vi.fn(),
}));
vi.mock("../../services/commands/revoke-user-sessions-command", () => ({
  revokeUserSessionsCommand: mockRevokeSessions,
}));
vi.mock("../../services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock("../../services/commands/start-impersonation-command", () => ({
  startImpersonationCommand: vi.fn(),
}));
vi.mock("../../services/commands/set-organization-role-command", () => ({
  setOrganizationRoleCommand: mockSetOrganizationRole,
}));
vi.mock("../../services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { UsersManager } from "../users-manager";

const ANN: UserAccountListItem = {
  ...ACTIVE_USER,
  id: testId("ann"),
  name: "Ann",
  email: "ann@acme.test",
  organizationRole: "member",
};
const BOB: UserAccountListItem = {
  ...ACTIVE_USER,
  id: testId("bob"),
  name: "Bob",
  email: "bob@acme.test",
  organizationRole: "member",
};
const CID: UserAccountListItem = {
  ...ACTIVE_USER,
  id: testId("cid"),
  name: "Cid",
  email: "cid@acme.test",
  suspended: true,
  banReason: "spam",
};

const FIFTY_PEOPLE: UserAccountListItem[] = Array.from(
  { length: 50 },
  (_, index) => ({
    ...ACTIVE_USER,
    id: `person-${index + 1}`,
    name: `Person ${index + 1}`,
    email: `person-${index + 1}@acme.test`,
  }),
);

const ROLES = ["admin", "member"];

interface Shown {
  items?: UserAccountListItem[];
  page?: Omit<PaginatedResult<UserAccountListItem>, "items">;
  filters?: Partial<UserListFilters>;
  locale?: "en" | "pl";
  serviceMode?: boolean;
}

function list({
  items = [ANN, BOB],
  page,
  filters = {},
  locale = "en",
  serviceMode = false,
}: Shown = {}) {
  return (
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-1"
        organizationName="Acme"
      >
        <UsersManager
          result={{ ...onlyPage(items), ...page }}
          filters={{ ...NEWEST_FIRST, ...filters }}
          currentUserId="me"
          currentUserRole="superadmin"
          adminImpersonation={false}
          impersonating={false}
          organizationId="org-1"
          currentOrgRole="owner"
          multiOrg={false}
          roles={[...ROLES]}
        />
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

function pushedParams(): Record<string, string> {
  expect(stableRouter.push).toHaveBeenCalledTimes(1);
  const url = new URL(
    String(stableRouter.push.mock.calls[0][0]),
    "http://test",
  );
  expect(url.pathname).toBe("/users");
  return Object.fromEntries(url.searchParams);
}

function header(name: string): HTMLElement {
  return screen.getByRole("columnheader", { name });
}

function rowOf(email: string): HTMLElement {
  const row = screen.getAllByText(email)[0].closest("tr");
  if (!row) {
    throw new Error(`no row for ${email}`);
  }
  return row;
}

function roleSelectOf(email: string): HTMLElement {
  return within(rowOf(email)).getByRole("combobox", { hidden: true });
}

async function chooseAdminFor(email: string) {
  const user = userEvent.setup();
  await user.click(roleSelectOf(email));
  await user.click(await screen.findByRole("option", { name: "Admin" }));
}

async function chooseAccountAction(email: string, action: string) {
  const user = userEvent.setup();
  await user.click(
    within(rowOf(email)).getByRole("button", { name: /^Account actions/ }),
  );
  await user.click(await screen.findByRole("menuitem", { name: action }));
  return user;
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
  currentSearch.value = "";
  window.localStorage.clear();
  mockBanUser.mockReset();
  mockUnbanUser.mockReset();
  mockRevokeSessions.mockReset();
  mockSetOrganizationRole.mockReset();
});

describe("UsersManager: search", () => {
  it.each([
    ["en", "Search by name or email"],
    ["pl", "Szukaj po nazwie lub adresie e-mail"],
  ] as const)("in %s the field %s shows the search", (locale, name) => {
    render(list({ locale, filters: { search: "jan" } }));

    expect(screen.getByRole("searchbox", { name })).toHaveValue("jan");
  });

  it("a new search keeps the filter and goes back to the first page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended&page=3";
    render(list({ items: [CID], filters: { status: "suspended", page: 3 } }));

    await user.type(screen.getByRole("searchbox"), "jan{Enter}");

    expect(pushedParams()).toEqual({ status: "suspended", search: "jan" });
  });
});

describe("UsersManager: status filter", () => {
  it("Suspended on page 3 goes to the first page of suspended accounts", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=3";
    render(list({ filters: { page: 3 } }));

    await user.click(screen.getByRole("button", { name: "Suspended" }));

    expect(stableRouter.push.mock.calls).toEqual([["/users?status=suspended"]]);
  });

  it("Suspended keeps the search, the order and the page size", async () => {
    const user = userEvent.setup();
    currentSearch.value =
      "search=ann&sortBy=name&sortDir=asc&pageSize=25&page=2";
    render(
      list({
        filters: { search: "ann", sortBy: "name", sortDir: "asc", page: 2 },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Suspended" }));

    expect(pushedParams()).toEqual({
      search: "ann",
      sortBy: "name",
      sortDir: "asc",
      pageSize: "25",
      status: "suspended",
    });
  });

  it("All removes the filter and the page and keeps the search", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=cid&status=suspended&page=2";
    render(
      list({
        items: [CID],
        filters: { search: "cid", status: "suspended", page: 2 },
      }),
    );

    await user.click(screen.getByRole("button", { name: "All" }));

    expect(pushedParams()).toEqual({ search: "cid" });
  });

  it.each([
    ["en", undefined, "All", "Suspended"],
    ["en", "suspended", "Suspended", "All"],
    ["pl", undefined, "Wszystkie", "Zawieszone"],
    ["pl", "suspended", "Zawieszone", "Wszystkie"],
  ] as const)(
    "in %s with the status %s the button %s is pressed and %s is not",
    (locale, status, pressed, other) => {
      render(list({ locale, items: [CID], filters: { status } }));

      expect(screen.getByRole("button", { name: pressed })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: other })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    },
  );
});

describe("UsersManager: order", () => {
  it.each([
    [{}, "Created", "descending"],
    [{ sortBy: "createdAt", sortDir: "asc" }, "Created", "ascending"],
    [{ sortBy: "name", sortDir: "asc" }, "Name", "ascending"],
    [{ sortBy: "email", sortDir: "desc" }, "Email", "descending"],
    [{ sortBy: "role", sortDir: "asc" }, "Role", "ascending"],
    [{ sortBy: "status", sortDir: "desc" }, "Status", "descending"],
    [
      { sortBy: "organizationRole", sortDir: "asc" },
      "Organization role",
      "ascending",
    ],
  ] as const)(
    "with the filters %j only the header %s has an arrow: %s",
    (filters, name, direction) => {
      render(list({ filters }));

      expect(header(name)).toHaveAttribute("aria-sort", direction);
      expect(
        screen
          .getAllByRole("columnheader")
          .filter((cell) => cell.hasAttribute("aria-sort")),
      ).toHaveLength(1);
    },
  );

  it.each([
    ["Name", {}, { sortBy: "name", sortDir: "asc" }],
    [
      "Name",
      { sortBy: "name", sortDir: "asc" },
      { sortBy: "name", sortDir: "desc" },
    ],
    ["Name", { sortBy: "name", sortDir: "desc" }, {}],
    ["Created", {}, { sortBy: "createdAt", sortDir: "asc" }],
    ["Created", { sortBy: "createdAt", sortDir: "asc" }, {}],
    [
      "Created",
      { sortBy: "name", sortDir: "asc" },
      { sortBy: "createdAt", sortDir: "desc" },
    ],
    ["Email", {}, { sortBy: "email", sortDir: "asc" }],
    ["Role", {}, { sortBy: "role", sortDir: "asc" }],
    ["Status", {}, { sortBy: "status", sortDir: "asc" }],
    [
      "Status",
      { sortBy: "status", sortDir: "asc" },
      { sortBy: "status", sortDir: "desc" },
    ],
    ["Organization role", {}, { sortBy: "organizationRole", sortDir: "asc" }],
  ] as const)(
    "a click on %s with the order %j gives %j on the first page",
    async (name, order, nextOrder) => {
      const user = userEvent.setup();
      currentSearch.value = new URLSearchParams({
        search: "a",
        pageSize: "25",
        page: "2",
        ...order,
      }).toString();
      render(list({ filters: { search: "a", page: 2, ...order } }));

      await user.click(within(header(name)).getByRole("button"));

      expect(pushedParams()).toEqual({
        search: "a",
        pageSize: "25",
        ...nextOrder,
      });
    },
  );

  it("a click with Shift sorts by the new column instead of two columns", async () => {
    const user = userEvent.setup();
    currentSearch.value = "sortBy=name&sortDir=asc";
    render(list({ filters: { sortBy: "name", sortDir: "asc" } }));

    await user.keyboard("{Shift>}");
    await user.click(within(header("Email")).getByRole("button"));
    await user.keyboard("{/Shift}");

    expect(pushedParams()).toEqual({ sortBy: "email", sortDir: "asc" });
  });

  it("shows the rows in the order of the database", () => {
    render(
      list({
        items: [CID, ANN, BOB],
        filters: { sortBy: "name", sortDir: "asc" },
      }),
    );

    expect(rowOf("cid@acme.test")).toAppearBefore(rowOf("ann@acme.test"));
    expect(rowOf("ann@acme.test")).toAppearBefore(rowOf("bob@acme.test"));
  });
});

describe("UsersManager: no rows", () => {
  it.each([
    ["en", "No users.", "No results"],
    ["pl", "Brak użytkowników.", "Brak wyników"],
  ] as const)(
    "in %s without a search and a filter says %s",
    (locale, noUsers, noResults) => {
      render(
        list({
          locale,
          items: [],
          filters: { sortBy: "name", sortDir: "asc", page: 3, pageSize: 25 },
        }),
      );

      expect(screen.getByText(noUsers)).toBeInTheDocument();
      expect(screen.queryByText(noResults)).not.toBeInTheDocument();
    },
  );

  it.each([
    ["en", { search: "nobody" }, "No results", "No users."],
    ["en", { status: "suspended" }, "No results", "No users."],
    [
      "pl",
      { search: "nobody", status: "suspended" },
      "Brak wyników",
      "Brak użytkowników.",
    ],
  ] as const)(
    "in %s with the filters %j says %s without page buttons",
    (locale, filters, noResults, noUsers) => {
      render(list({ locale, items: [], filters }));

      expect(screen.getByText(noResults)).toBeInTheDocument();
      expect(screen.queryByText(noUsers)).not.toBeInTheDocument();
      expect(screen.queryByText(/\d+–\d+/)).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Next|Następna)$/ }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Previous|Poprzednia)$/ }),
      ).toBeNull();
    },
  );

  it("a search without results can be changed", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=nobody";
    render(list({ items: [], filters: { search: "nobody" } }));

    expect(screen.getByRole("searchbox")).toHaveValue("nobody");
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "ann{Enter}");

    expect(stableRouter.push.mock.calls).toEqual([
      ["/users"],
      ["/users?search=ann"],
    ]);
  });

  it("a filter without results can be removed", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended";
    render(list({ items: [], filters: { status: "suspended" } }));

    await user.click(screen.getByRole("button", { name: "All" }));

    expect(stableRouter.push.mock.calls).toEqual([["/users"]]);
  });
});

describe("UsersManager: pages", () => {
  const FIRST_OF_HUNDRED = {
    totalItems: 5000,
    totalPages: 100,
    currentPage: 1,
    pageSize: 50,
  };

  it.each([
    ["en", "1–50 of 5,000"],
    ["pl", "1–50 z 5000"],
  ] as const)(
    "5,000 accounts in %s are 50 rows and the text %s",
    (locale, range) => {
      render(list({ locale, items: FIFTY_PEOPLE, page: FIRST_OF_HUNDRED }));

      expect(screen.getByText(range)).toBeInTheDocument();
      expect(
        within(screen.getByRole("table")).getAllByRole("row"),
      ).toHaveLength(51);
    },
  );

  it("the next page keeps the search, the filter and the order", async () => {
    const user = userEvent.setup();
    currentSearch.value =
      "search=person&status=suspended&sortBy=name&sortDir=asc";
    render(
      list({
        items: FIFTY_PEOPLE,
        page: FIRST_OF_HUNDRED,
        filters: {
          search: "person",
          status: "suspended",
          sortBy: "name",
          sortDir: "asc",
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(pushedParams()).toEqual({
      search: "person",
      status: "suspended",
      sortBy: "name",
      sortDir: "asc",
      page: "2",
    });
  });

  it("another page size goes back to the first page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=person&page=2";
    render(
      list({
        items: FIFTY_PEOPLE,
        page: { ...FIRST_OF_HUNDRED, currentPage: 2 },
        filters: { search: "person", page: 2 },
      }),
    );

    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "100" }));

    expect(pushedParams()).toEqual({ search: "person", pageSize: "100" });
  });
});

describe("UsersManager: hidden columns", () => {
  async function hideEmail() {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("switch", { name: "Email" }));
  }

  function headers(): (string | null)[] {
    return screen
      .getAllByRole("columnheader", { hidden: true })
      .map((cell) => cell.textContent);
  }

  it("a hidden column stays hidden on the next page and under a filter", async () => {
    const { rerender } = render(list({ items: [ANN] }));
    expect(headers()).toContain("Email");

    await hideEmail();
    expect(headers()).not.toContain("Email");

    rerender(list({ items: [BOB], filters: { page: 2 } }));
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(headers()).not.toContain("Email");

    rerender(list({ items: [CID], filters: { status: "suspended" } }));
    expect(screen.getByText("Cid")).toBeInTheDocument();
    expect(headers()).toEqual([
      "Name",
      "Role",
      "Status",
      "Created",
      "Organization role",
      "Actions",
    ]);
  });

  it("the menu offers every column but the actions", async () => {
    const user = userEvent.setup();
    render(list());

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await screen.findByRole("switch", { name: "Email" });

    expect(
      screen
        .getAllByRole("switch")
        .map((column) => column.getAttribute("aria-label")),
    ).toEqual([
      "Name",
      "Email",
      "Role",
      "Status",
      "Created",
      "Organization role",
    ]);
  });

  it("is remembered under the key of the users list", async () => {
    render(list());

    await hideEmail();

    expect(window.localStorage.getItem("data-table:columns:users")).toBe(
      '{"email":false}',
    );
  });

  it("a remembered column is hidden when the page opens again", () => {
    window.localStorage.setItem("data-table:columns:users", '{"email":false}');

    render(list());

    expect(headers()).not.toContain("Email");
    expect(headers()).toContain("Name");
  });
});

describe("UsersManager: state of a row when the page changes", () => {
  it("an open role confirmation for Ann does not move to Bob", async () => {
    const { rerender } = render(list({ items: [ANN], serviceMode: true }));
    await chooseAdminFor("ann@acme.test");
    expect(await screen.findByText("Service mode")).toBeInTheDocument();

    rerender(list({ items: [BOB], filters: { page: 2 }, serviceMode: true }));

    await waitFor(() =>
      expect(screen.queryByText("Service mode")).not.toBeInTheDocument(),
    );
    expect(roleSelectOf("bob@acme.test")).toBeEnabled();
    expect(mockSetOrganizationRole).not.toHaveBeenCalled();
  });

  it("a role change in progress for Ann does not block Bob", async () => {
    mockSetOrganizationRole.mockReturnValue(new Promise(() => {}));
    const { rerender } = render(list({ items: [ANN] }));
    await chooseAdminFor("ann@acme.test");
    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeDisabled());

    rerender(list({ items: [BOB], filters: { page: 2 } }));

    expect(roleSelectOf("bob@acme.test")).toBeEnabled();
  });

  it("an account action waiting for Ann does not move to Bob", async () => {
    const { rerender } = render(list({ items: [ANN] }));
    await chooseAccountAction("ann@acme.test", "Sign out everywhere");
    expect(
      await screen.findByText("Sign Ann out everywhere?"),
    ).toBeInTheDocument();

    rerender(list({ items: [BOB], filters: { page: 2 } }));

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(mockRevokeSessions).not.toHaveBeenCalled();
  });

  it("a row belongs to its user, not to its place in the table", () => {
    const { rerender } = render(list({ items: [ANN] }));
    const annRow = rowOf("ann@acme.test");

    rerender(list({ items: [BOB, ANN] }));
    expect(rowOf("ann@acme.test")).toBe(annRow);

    rerender(list({ items: [BOB], filters: { page: 2 } }));
    expect(rowOf("bob@acme.test")).not.toBe(annRow);
    expect(annRow).not.toBeInTheDocument();
  });
});

describe("UsersManager: a row action keeps the address", () => {
  it("suspending on page 2 of a search refreshes the list and goes nowhere", async () => {
    mockBanUser.mockResolvedValue({ success: true, data: {} });
    currentSearch.value = "page=2&search=ann";
    render(list({ items: [ANN], filters: { page: 2, search: "ann" } }));

    const user = await chooseAccountAction("ann@acme.test", "Suspend account");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox"), "spam");
    await user.click(dialog.getByRole("button", { name: "Suspend account" }));

    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    expect(mockBanUser.mock.calls[0]?.[0]).toMatchObject({
      userId: testId("ann"),
      reason: "spam",
    });
    expect(stableRouter.push).not.toHaveBeenCalled();
    expect(stableRouter.replace).not.toHaveBeenCalled();
    expect(await screen.findByRole("searchbox")).toHaveValue("ann");
  });
});

describe("UsersManager: waiting for the next page", () => {
  const FIRST_OF_TWO = {
    totalItems: 60,
    totalPages: 2,
    currentPage: 1,
    pageSize: 50,
  };
  type User = ReturnType<typeof userEvent.setup>;
  const actions: [string, (user: User) => Promise<void>][] = [
    [
      "a new order",
      (user) => user.click(within(header("Name")).getByRole("button")),
    ],
    [
      "a new search",
      (user) => user.type(screen.getByRole("searchbox"), "bob{Enter}"),
    ],
    [
      "a filter",
      (user) => user.click(screen.getByRole("button", { name: "Suspended" })),
    ],
    [
      "the next page",
      (user) => user.click(screen.getByRole("button", { name: "Next" })),
    ],
  ];

  it.each(actions)(
    "after %s the table is busy and dimmed until the page arrives",
    async (_label, perform) => {
      const user = userEvent.setup();
      const { Pages, arrive } = slowPages<Shown>(stableRouter);
      render(
        <Pages first={{ items: [ANN], page: FIRST_OF_TWO }}>
          {(page) => list(page)}
        </Pages>,
      );
      expect(isBusy(screen.getByRole("table"))).toBe(false);
      expect(isDimmed(screen.getByRole("table"))).toBe(false);

      await act(() => perform(user));

      expect(rowOf("ann@acme.test")).toBeInTheDocument();
      expect(isBusy(screen.getByRole("table"))).toBe(true);
      expect(isDimmed(screen.getByRole("table"))).toBe(true);
      expect(isBusy(screen.getByRole("searchbox"))).toBe(false);

      await arrive({ items: [BOB], page: FIRST_OF_TWO });

      expect(rowOf("bob@acme.test")).toBeInTheDocument();
      expect(isBusy(screen.getByRole("table"))).toBe(false);
      expect(isDimmed(screen.getByRole("table"))).toBe(false);
    },
  );
});

describe("UsersManager: two quick changes", () => {
  it.each([
    ["without Enter", "jan"],
    ["with Enter", "jan{Enter}"],
  ])(
    "a search typed %s and Suspended clicked at once are both in the address",
    async (_label, typed) => {
      const user = userEvent.setup();
      currentSearch.value = "pageSize=25&page=2";
      const { Pages } = slowPages<Shown>(stableRouter);
      render(
        <Pages first={{ filters: { page: 2 } }}>{(page) => list(page)}</Pages>,
      );

      await act(() => user.type(screen.getByRole("searchbox"), typed));
      await act(() =>
        user.click(screen.getByRole("button", { name: "Suspended" })),
      );

      const address = new URL(
        String(stableRouter.push.mock.lastCall?.[0]),
        "http://test",
      );
      expect(address.pathname).toBe("/users");
      expect(Object.fromEntries(address.searchParams)).toEqual({
        pageSize: "25",
        search: "jan",
        status: "suspended",
      });
    },
  );
});

const LONG_NAME =
  "Maximiliana Alexandra von Hohenstein-Wittgenstein zu Lichtenberg";
const LONG_EMAIL =
  "maximiliana.alexandra.von.hohenstein-wittgenstein.zu.lichtenberg@acme.test";

describe("UsersManager: a table that fits the window", () => {
  let restoreWidth = () => {};

  afterEach(() => {
    restoreWidth();
  });

  it("a long name and a long email are cut at a maximum width and have the full text in the title", () => {
    render(list({ items: [{ ...ANN, name: LONG_NAME, email: LONG_EMAIL }] }));

    const row = within(rowOf(LONG_EMAIL));
    const cut = [
      row.getByTitle(LONG_NAME),
      ...row.getAllByText(LONG_EMAIL, { selector: "*" }),
    ];
    expect(cut).toHaveLength(3);
    for (const text of cut) {
      expect(text).toHaveClass("truncate");
      expect(
        text.closest('td[class*="max-w-"], td [class*="max-w-"]'),
      ).not.toBeNull();
    }
    expect(row.getAllByTitle(LONG_EMAIL)).toHaveLength(2);
    expect(row.getByTitle(LONG_NAME)).toHaveTextContent(LONG_NAME);
  });

  it("on a wide screen every column is shown and the email is only in its own cell", () => {
    restoreWidth = showOn("desktop");
    render(list({ items: [ANN] }));

    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual([
      "Name",
      "Email",
      "Role",
      "Status",
      "Created",
      "Organization role",
      "Actions",
    ]);
    const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
    expect(cells).toHaveLength(7);
    expect(cells[0]).toHaveAccessibleName("Ann");
    expect(cells[1]).toHaveAccessibleName("ann@acme.test");
  });

  it.each<ScreenWidth>(["phone", "tablet"])(
    "on a %s the email is under the name and the columns Email and Created are not shown",
    (width) => {
      restoreWidth = showOn(width);
      render(list({ items: [ANN] }));

      expect(
        screen.getAllByRole("columnheader").map((cell) => cell.textContent),
      ).toEqual(["Name", "Role", "Status", "Organization role", "Actions"]);
      const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
      expect(cells).toHaveLength(5);
      const [name, email] = [
        within(cells[0]).getByText("Ann"),
        within(cells[0]).getByText("ann@acme.test"),
      ];
      expect(name).toBeVisible();
      expect(email).toBeVisible();
      expect(name).toAppearBefore(email);
    },
  );

  it("on a laptop the email is still under the name and only the column Email is not shown", () => {
    restoreWidth = showOn("laptop");
    render(list({ items: [ANN] }));

    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual([
      "Name",
      "Role",
      "Status",
      "Created",
      "Organization role",
      "Actions",
    ]);
    const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
    expect(cells).toHaveLength(6);
    expect(cells[0]).toHaveAccessibleName(/^Ann\s*ann@acme\.test$/);
    expect(cells[3]).toHaveAccessibleName("1/1/26");
  });

  it("on a phone the column menu still has the columns Email and Created", async () => {
    restoreWidth = showOn("phone");
    const user = userEvent.setup();
    render(list({ items: [ANN] }));

    await user.click(screen.getByRole("button", { name: "Columns" }));

    for (const name of ["Email", "Created"]) {
      expect(await screen.findByRole("switch", { name })).toBeChecked();
    }
  });

  it("only the actions stick to the right edge, on a background that hides the cells below", () => {
    render(list({ items: [ANN] }));

    const [headerRow, row] = screen.getAllByRole("row");
    for (const sticky of [headerRow.lastElementChild, row.lastElementChild]) {
      expect(sticky).toHaveClass("sticky", "right-0");
      expect(sticky?.getAttribute("class")).toMatch(
        /(^|\s)bg-(?!transparent)[^\s/]+(\s|$)/,
      );
    }
    expect(
      [...headerRow.children, ...row.children].filter((cell) =>
        cell.classList.contains("sticky"),
      ),
    ).toHaveLength(2);
  });

  it("a list without results on a phone still says so", () => {
    restoreWidth = showOn("phone");
    render(list({ items: [], filters: { search: "nobody" } }));

    expect(screen.getByRole("cell", { name: "No results" })).toBeVisible();
  });
});

describe("UsersManager: the pressed status button", () => {
  function expectPressed(name: string, other: string) {
    expect(screen.getByRole("button", { name })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: other })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  }

  async function clickWhileWaiting(name: string) {
    const user = userEvent.setup();
    await act(() => user.click(screen.getByRole("button", { name })));
    expect(isBusy(screen.getByRole("table"))).toBe(true);
  }

  it.each([
    [undefined, "Suspended", "All"],
    ["suspended", "All", "Suspended"],
  ] as const)(
    "with the status %s a click on %s presses it before the page arrives, and it stays pressed",
    async (status, clicked, other) => {
      currentSearch.value = status ? `status=${status}` : "";
      const { Pages, arrive } = slowPages<Shown>(stableRouter);
      render(
        <Pages first={{ filters: { status } }}>{(page) => list(page)}</Pages>,
      );
      expectPressed(other, clicked);

      await clickWhileWaiting(clicked);
      expectPressed(clicked, other);

      await arrive({
        filters: { status: status ? undefined : "suspended" },
      });
      expect(isBusy(screen.getByRole("table"))).toBe(false);
      expectPressed(clicked, other);
    },
  );

  it("goes back to the address when the navigation is given up", async () => {
    const { Pages, arrive } = slowPages<Shown>(stableRouter);
    render(<Pages first={{}}>{(page) => list(page)}</Pages>);
    await clickWhileWaiting("Suspended");
    expectPressed("Suspended", "All");

    await arrive({});

    expectPressed("All", "Suspended");
  });

  it("Suspended and then All before the page arrives press All and ask for the plain list", async () => {
    const { Pages } = slowPages<Shown>(stableRouter);
    render(<Pages first={{}}>{(page) => list(page)}</Pages>);

    await clickWhileWaiting("Suspended");
    await clickWhileWaiting("All");

    expectPressed("All", "Suspended");
    expect(stableRouter.push.mock.calls).toEqual([
      ["/users?status=suspended"],
      ["/users"],
    ]);
  });

  it("a new order while waiting keeps Suspended pressed", async () => {
    const user = userEvent.setup();
    const { Pages } = slowPages<Shown>(stableRouter);
    render(<Pages first={{}}>{(page) => list(page)}</Pages>);

    await clickWhileWaiting("Suspended");
    await act(() => user.click(within(header("Name")).getByRole("button")));

    expectPressed("Suspended", "All");
  });

  it("a new search does not change the pressed button", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended";
    const { Pages } = slowPages<Shown>(stableRouter);
    render(
      <Pages first={{ filters: { status: "suspended" } }}>
        {(page) => list(page)}
      </Pages>,
    );

    await act(() => user.type(screen.getByRole("searchbox"), "ann{Enter}"));

    expect(isBusy(screen.getByRole("table"))).toBe(true);
    expectPressed("Suspended", "All");
  });
});

describe("UsersManager: names for screen readers", () => {
  it.each([
    ["en", "Users", "Actions"],
    ["pl", "Użytkownicy", "Akcje"],
  ] as const)(
    "in %s the table is named %s and the last header is %s for screen readers only",
    (locale, name, actions) => {
      render(list({ locale }));

      expect(screen.getByRole("table", { name })).toBeInTheDocument();
      const headerCell = screen.getByRole("columnheader", { name: actions });
      expect(headerCell.nextElementSibling).toBeNull();
      expect(within(headerCell).getByText(actions)).toHaveClass("sr-only");
      expect(within(headerCell).queryByRole("button")).toBeNull();
    },
  );
});

describe("UsersManager: the name of the row menu", () => {
  it.each([
    ["en", "Account actions: Ann", "Account actions: Bob"],
    ["pl", "Akcje konta: Ann", "Akcje konta: Bob"],
  ] as const)(
    "in %s the menus of two rows are named %s and %s",
    (locale, menuOfAnn, menuOfBob) => {
      render(list({ locale }));

      expect(rowOf("ann@acme.test")).toContainElement(
        screen.getByRole("button", { name: menuOfAnn }),
      );
      expect(rowOf("bob@acme.test")).toContainElement(
        screen.getByRole("button", { name: menuOfBob }),
      );
    },
  );
});

describe("UsersManager: the focus after a row action", () => {
  let restoreFocusRules = () => {};

  beforeEach(() => {
    restoreFocusRules = focusLikeABrowser();
  });

  afterEach(() => {
    restoreFocusRules();
  });

  function menuButtonOf(email: string): HTMLElement {
    return within(rowOf(email)).getByRole("button", {
      name: /^Account actions/,
      hidden: true,
    });
  }

  it.each([
    [
      "changed",
      { success: true, data: { userId: testId("bob"), role: "admin" } },
    ],
    ["refused", { success: false, error: "This role cannot be assigned" }],
  ])(
    "a role that is %s gives the focus back to the select of this row",
    async (_label, result) => {
      let answer: (value: unknown) => void = () => {};
      mockSetOrganizationRole.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const { rerender } = render(list());

      await chooseAdminFor("bob@acme.test");
      await waitFor(() => expect(roleSelectOf("bob@acme.test")).toBeDisabled());
      await act(async () => answer(result));
      rerender(list());

      await expectFocusToSettleOn(() => roleSelectOf("bob@acme.test"));
    },
  );

  it("a role change cancelled in service mode gives the focus back to the select", async () => {
    const user = userEvent.setup();
    render(list({ serviceMode: true }));

    await chooseAdminFor("bob@acme.test");
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await expectFocusToSettleOn(() => roleSelectOf("bob@acme.test"));
    expect(mockSetOrganizationRole).not.toHaveBeenCalled();
  });

  it("a role change that ends after the person went to another row leaves the focus there", async () => {
    let answer: (value: unknown) => void = () => {};
    mockSetOrganizationRole.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(list());
    await chooseAdminFor("ann@acme.test");
    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeDisabled());
    act(() => roleSelectOf("bob@acme.test").focus());

    await act(async () =>
      answer({ success: true, data: { userId: testId("ann"), role: "admin" } }),
    );

    await expectFocusToSettleOn(() => roleSelectOf("bob@acme.test"));
  });

  it("a suspended account gives the focus to the menu button of its row", async () => {
    mockBanUser.mockResolvedValue({ success: true, data: {} });
    const { rerender } = render(list());

    const user = await chooseAccountAction("bob@acme.test", "Suspend account");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox"), "spam");
    await user.click(dialog.getByRole("button", { name: "Suspend account" }));
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ items: [ANN, { ...BOB, suspended: true }] }));

    await expectFocusToSettleOn(() => menuButtonOf("bob@acme.test"));
  });

  it("a restored account gives the focus to the menu button of its row", async () => {
    mockUnbanUser.mockResolvedValue({ success: true, data: {} });
    const { rerender } = render(list({ items: [ANN, CID] }));

    const user = await chooseAccountAction("cid@acme.test", "Restore access");
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ items: [ANN, { ...CID, suspended: false }] }));

    await expectFocusToSettleOn(() => menuButtonOf("cid@acme.test"));
  });

  it.each([
    ["Suspend account", "bob@acme.test", "dialog"],
    ["Restore access", "cid@acme.test", "alertdialog"],
    ["Sign out everywhere", "bob@acme.test", "alertdialog"],
  ])(
    "%s cancelled with the button or Escape gives the focus back to the menu button",
    async (action, email, role) => {
      render(list({ items: [ANN, BOB, CID] }));

      const user = await chooseAccountAction(email, action);
      const dialog = within(await screen.findByRole(role));
      await user.click(dialog.getByRole("button", { name: "Cancel" }));
      await expectFocusToSettleOn(() => menuButtonOf(email));

      await chooseAccountAction(email, action);
      await screen.findByRole(role);
      await user.keyboard("{Escape}");
      await expectFocusToSettleOn(() => menuButtonOf(email));
    },
  );

  it("Restore access cancelled in the service mode dialog gives the focus back to the menu button", async () => {
    render(list({ items: [ANN, CID], serviceMode: true }));

    const user = await chooseAccountAction("cid@acme.test", "Restore access");
    await user.click(await screen.findByRole("button", { name: "Confirm" }));
    await screen.findByText("Service mode");
    await user.click(await screen.findByRole("button", { name: "Cancel" }));

    await expectFocusToSettleOn(() => menuButtonOf("cid@acme.test"));
    expect(mockUnbanUser).not.toHaveBeenCalled();
  });

  const DAN: UserAccountListItem = {
    ...CID,
    id: testId("dan"),
    name: "Dan",
    email: "dan@acme.test",
  };
  const EVE: UserAccountListItem = {
    ...CID,
    id: testId("eve"),
    name: "Eve",
    email: "eve@acme.test",
  };
  const OWN_ROW: UserAccountListItem = {
    ...CID,
    id: "me",
    name: "Me",
    email: "me@acme.test",
  };

  async function suspend(email: string) {
    mockBanUser.mockResolvedValue({ success: true, data: {} });
    const user = await chooseAccountAction(email, "Suspend account");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox"), "spam");
    await user.click(dialog.getByRole("button", { name: "Suspend account" }));
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
  }

  async function restore(email: string) {
    mockUnbanUser.mockResolvedValue({ success: true, data: {} });
    const user = await chooseAccountAction(email, "Restore access");
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
  }

  it.each([
    ["the first", "the next row", [CID, DAN, EVE], CID, [DAN, EVE], DAN],
    ["the middle one", "the next row", [CID, DAN, EVE], DAN, [CID, EVE], EVE],
    ["the last", "the previous row", [CID, DAN, EVE], EVE, [CID, DAN], DAN],
    [
      "the one before the own row",
      "the next row that has a menu",
      [CID, OWN_ROW, DAN],
      CID,
      [OWN_ROW, DAN],
      DAN,
    ],
  ])(
    "restoring %s under the Suspended filter moves the focus to the menu of %s",
    async (_place, _target, items, restored, left, target) => {
      const filters = { status: "suspended" as const };
      const { rerender } = render(list({ items, filters }));

      await restore(restored.email);
      rerender(list({ items: left, filters }));

      await expectFocusToSettleOn(() => menuButtonOf(target.email));
    },
  );

  it.each([
    ["the first", "the next row", ANN, [BOB], BOB],
    ["the last", "the previous row", BOB, [ANN], ANN],
  ])(
    "suspending %s in the order by status, which moves it to another page, moves the focus to the menu of %s",
    async (_place, _target, suspended, left, target) => {
      const filters = { sortBy: "status", sortDir: "asc" } as const;
      const { rerender } = render(list({ items: [ANN, BOB], filters }));

      await suspend(suspended.email);
      rerender(list({ items: left, filters }));

      await expectFocusToSettleOn(() => menuButtonOf(target.email));
    },
  );

  it.each([
    ["nobody left", [CID], []],
    ["only the own row left", [CID, OWN_ROW], [OWN_ROW]],
  ])(
    "restoring Cid under the Suspended filter with %s moves the focus to the named table area",
    async (_label, items, left) => {
      const filters = { status: "suspended" as const };
      const { rerender } = render(list({ items, filters }));

      await restore("cid@acme.test");
      rerender(list({ items: left, filters }));

      await expectFocusToSettleOn(() =>
        screen.getByRole("region", { name: "Users" }),
      );
    },
  );

  it("a cancelled Sign in as gives the focus back to its button", async () => {
    const user = userEvent.setup();
    render(list());
    const signInAsBob = () =>
      within(rowOf("bob@acme.test")).getByRole("button", {
        name: "Sign in as",
        hidden: true,
      });

    await user.click(signInAsBob());
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await expectFocusToSettleOn(signInAsBob);
  });
});
