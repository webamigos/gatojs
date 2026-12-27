import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { TestIntlProvider } from "@/test/intl";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { showOn, type ScreenWidth } from "@/test/screen-width";
import { isBusy, isDimmed, slowPages } from "@/test/slow-pages";
import type { PaginatedResult } from "@/shared/types/common";
import type { MemberListFilters } from "../../contracts/member-list.schemas";
import type {
  OrganizationInvitationRow,
  OrganizationMemberListItem,
} from "../../contracts/organization-members.types";
import organizationsEn from "../../i18n/en.json";
import organizationsPl from "../../i18n/pl.json";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

const {
  stableRouter,
  currentSearch,
  mockRemoveMember,
  mockUpdateMemberRole,
  mockCancelInvitation,
} = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
  mockRemoveMember: vi.fn(),
  mockUpdateMemberRole: vi.fn(),
  mockCancelInvitation: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));
vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: vi.fn(),
      removeMember: mockRemoveMember,
      cancelInvitation: mockCancelInvitation,
      updateMemberRole: mockUpdateMemberRole,
    },
  },
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { OrganizationMembers } from "../organization-members";

const MESSAGES = {
  en: { ...coreEn, organizations: organizationsEn },
  pl: { ...corePl, organizations: organizationsPl },
};

const OLGA: OrganizationMemberListItem = {
  memberId: "m-olga",
  userId: "u-olga",
  name: "Olga",
  email: "olga@acme.test",
  role: "owner",
  suspended: false,
  assignableRoles: [],
  joinedAt: "2026-01-01T10:00:00.000Z",
};
const ANN: OrganizationMemberListItem = {
  memberId: "m-ann",
  userId: "u-ann",
  name: "Ann",
  email: "ann@acme.test",
  role: "member",
  suspended: false,
  assignableRoles: ["admin", "member"],
  joinedAt: "2026-01-02T10:00:00.000Z",
};
const BOB: OrganizationMemberListItem = {
  memberId: "m-bob",
  userId: "u-bob",
  name: "Bob",
  email: "bob@acme.test",
  role: "member",
  suspended: false,
  assignableRoles: ["admin", "member"],
  joinedAt: "2026-01-03T10:00:00.000Z",
};
const CID: OrganizationMemberListItem = {
  ...BOB,
  memberId: "m-cid",
  userId: "u-cid",
  name: "Cid",
  email: "cid@acme.test",
  suspended: true,
};

const INVITATIONS: OrganizationInvitationRow[] = [
  {
    id: "inv-1",
    email: "first@new.test",
    role: "member",
    status: "pending",
    expiresAt: null,
    expired: false,
  },
  {
    id: "inv-2",
    email: "second@new.test",
    role: "admin",
    status: "pending",
    expiresAt: null,
    expired: false,
  },
];

const FIRST_OF_THREE = {
  totalItems: 120,
  totalPages: 3,
  currentPage: 1,
  pageSize: 50,
};

interface Shown {
  items?: OrganizationMemberListItem[];
  page?: Omit<PaginatedResult<OrganizationMemberListItem>, "items">;
  filters?: Partial<MemberListFilters>;
  invitations?: OrganizationInvitationRow[];
  inviteRoles?: string[];
  currentUserId?: string;
  locale?: "en" | "pl";
  timezone?: string;
}

function list({
  items = [OLGA, ANN, BOB],
  page,
  filters = {},
  invitations = [],
  inviteRoles = ["admin", "member"],
  currentUserId = "u-olga",
  locale = "en",
  timezone = "UTC",
}: Shown = {}) {
  return (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <TimezoneProvider timezone={timezone}>
        <OrganizationMembers
          organizationName="Acme"
          currentUserId={currentUserId}
          currentRole="owner"
          result={{ ...onlyPage(items), ...page }}
          filters={{ ...OLDEST_FIRST, ...filters }}
          invitations={invitations}
          inviteRoles={inviteRoles}
        />
      </TimezoneProvider>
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

function table(): HTMLElement {
  return screen.getByRole("table", { hidden: true });
}

function header(name: string): HTMLElement {
  return screen.getByRole("columnheader", { name });
}

function headers(): (string | null)[] {
  return screen
    .getAllByRole("columnheader", { hidden: true })
    .map((cell) => cell.textContent);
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

function removeButtonOf(email: string): HTMLElement {
  return within(rowOf(email)).getByRole("button", {
    name: /^Remove/,
    hidden: true,
  });
}

const REMOVE_ANN = "Remove Ann from the organization?";

function answerRemovalOf(email: string, button = "Remove") {
  const questions: Record<string, string> = {
    "ann@acme.test": REMOVE_ANN,
    "bob@acme.test": "Remove Bob from the organization?",
    "cid@acme.test": "Remove Cid from the organization?",
  };
  return act(() => answerQuestion(questions[email], button));
}

async function makeAdmin(email: string) {
  const user = userEvent.setup();
  await user.click(roleSelectOf(email));
  await user.click(await screen.findByRole("option", { name: "Admin" }));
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
  mockRemoveMember.mockReset();
  mockUpdateMemberRole.mockReset();
  mockCancelInvitation.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OrganizationMembers: rows", () => {
  it("the own row has the avatar, the name, (You) and the email, and nothing to change", () => {
    render(
      list({
        items: [{ ...ANN, role: "admin", assignableRoles: [] }, BOB],
        currentUserId: "u-ann",
      }),
    );

    const own = within(rowOf("ann@acme.test"));
    expect(own.getByText("A")).toBeInTheDocument();
    expect(own.getByText("Ann")).toBeInTheDocument();
    expect(own.getByText("(You)")).toBeInTheDocument();
    expect(own.getByText("Admin")).toBeInTheDocument();
    expect(own.queryByRole("combobox")).toBeNull();
    expect(own.queryByRole("button")).toBeNull();
    expect(
      within(rowOf("bob@acme.test")).queryByText("(You)"),
    ).not.toBeInTheDocument();
  });

  it("an owner seen by another owner has no Remove", () => {
    render(list({ items: [OLGA, ANN], currentUserId: "u-other-owner" }));

    const owner = within(rowOf("olga@acme.test"));
    expect(owner.getByText("Owner")).toBeInTheDocument();
    expect(owner.queryByRole("button")).toBeNull();
    expect(removeButtonOf("ann@acme.test")).toBeInTheDocument();
  });

  it("another member seen by an owner has the role select and Remove", async () => {
    const user = userEvent.setup();
    render(list());

    expect(removeButtonOf("ann@acme.test")).toBeEnabled();
    expect(roleSelectOf("ann@acme.test")).toHaveTextContent("Member");
    await user.click(roleSelectOf("ann@acme.test"));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Admin",
      "Member",
    ]);
  });

  it("a plain member sees the people, the search and nothing to manage", () => {
    render(
      list({
        items: [
          { ...OLGA, assignableRoles: [] },
          { ...ANN, assignableRoles: [] },
          { ...BOB, assignableRoles: [] },
        ],
        currentUserId: "u-ann",
        inviteRoles: [],
        invitations: INVITATIONS,
      }),
    );

    expect(rowOf("bob@acme.test")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
    expect(within(table()).queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(screen.queryByText("Invite someone")).toBeNull();
    expect(screen.queryByText("Pending invitations")).toBeNull();
    expect(screen.queryByText("first@new.test")).toBeNull();
  });

  it.each([
    [
      "en",
      "Active",
      "Suspended",
      "This account is suspended by an administrator",
    ],
    [
      "pl",
      "Aktywny",
      "Zawieszony",
      "To konto zostało zawieszone przez administratora",
    ],
  ] as const)(
    "in %s an active member is %s and a suspended one is %s with the hint %s",
    async (locale, active, suspended, hint) => {
      const user = userEvent.setup();
      render(list({ locale, items: [ANN, CID] }));

      const ann = within(rowOf("ann@acme.test"));
      const cid = within(rowOf("cid@acme.test"));
      const statusOfCid = within(cid.getAllByRole("cell")[3]);
      expect(ann.getByText(active)).toBeInTheDocument();
      expect(ann.queryByText(suspended)).toBeNull();
      expect(cid.queryByText(active)).toBeNull();
      expect(screen.queryByText(hint)).toBeNull();

      await user.hover(statusOfCid.getByText(suspended));

      expect(await screen.findByText(hint)).toBeInTheDocument();
    },
  );

  it.each([
    ["pl", "Europe/Warsaw", "29.03.2026"],
    ["pl", "America/New_York", "28.03.2026"],
    ["en", "Europe/Warsaw", "3/29/26"],
    ["en", "America/New_York", "3/28/26"],
  ] as const)(
    "in %s the join date 2026-03-29T01:30:00Z for %s is %s",
    (locale, timezone, date) => {
      render(
        list({
          locale,
          timezone,
          items: [{ ...ANN, joinedAt: "2026-03-29T01:30:00.000Z" }],
        }),
      );

      expect(
        within(rowOf("ann@acme.test")).getByText(date),
      ).toBeInTheDocument();
    },
  );

  it.each([
    ["en", "Members", ["Name", "Email", "Role", "Status", "Joined", "Actions"]],
    [
      "pl",
      "Członkowie",
      ["Imię i nazwisko", "E-mail", "Rola", "Status", "Dołączył(a)", "Akcje"],
    ],
  ] as const)(
    "in %s the table is named %s and has the columns %j",
    (locale, name, columns) => {
      render(list({ locale }));

      expect(screen.getByRole("table", { name })).toBeInTheDocument();
      expect(headers()).toEqual(columns);
    },
  );
});

describe("OrganizationMembers: search and status filter", () => {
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

  it("Suspended keeps the search, the order and the page size, and drops the page", async () => {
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

  it("All as the last parameter to remove gives the plain address", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended&page=2";
    render(list({ items: [CID], filters: { status: "suspended", page: 2 } }));

    await user.click(screen.getByRole("button", { name: "All" }));

    expect(stableRouter.push.mock.calls).toEqual([["/users"]]);
  });

  it.each([
    ["en", undefined, "All", "Suspended"],
    ["en", "suspended", "Suspended", "All"],
    ["pl", undefined, "Wszyscy", "Zawieszeni"],
    ["pl", "suspended", "Zawieszeni", "Wszyscy"],
  ] as const)(
    "in %s with the status %s the button %s is pressed and %s is not",
    (locale, status, pressed, other) => {
      render(list({ locale, items: [ANN], filters: { status } }));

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

  it.each([
    ["en", { search: "nobody" }, "No results", "Invite someone"],
    ["en", { status: "suspended" }, "No results", "Invite someone"],
    ["pl", { search: "nobody" }, "Brak wyników", "Zaproś osobę"],
  ] as const)(
    "in %s with nobody found for %j says %s without page buttons and keeps the search and the invite form",
    (locale, filters, noResults, inviteTitle) => {
      render(list({ locale, items: [], filters }));

      expect(within(table()).getByText(noResults)).toBeInTheDocument();
      expect(screen.getByRole("searchbox")).toBeInTheDocument();
      expect(screen.getByText(inviteTitle)).toBeInTheDocument();
      expect(screen.getByLabelText("Email")).toBeEnabled();
      expect(screen.queryByText(/\d+–\d+/)).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Next|Następna)$/ }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Previous|Poprzednia)$/ }),
      ).toBeNull();
    },
  );
});

describe("OrganizationMembers: order", () => {
  it.each([
    [{}, "Joined", "ascending"],
    [{ sortBy: "joinedAt", sortDir: "desc" }, "Joined", "descending"],
    [{ sortBy: "name", sortDir: "asc" }, "Name", "ascending"],
    [{ sortBy: "email", sortDir: "desc" }, "Email", "descending"],
    [{ sortBy: "role", sortDir: "asc" }, "Role", "ascending"],
    [{ sortBy: "status", sortDir: "desc" }, "Status", "descending"],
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
    ["Joined", {}, { sortBy: "joinedAt", sortDir: "desc" }],
    ["Joined", { sortBy: "joinedAt", sortDir: "desc" }, {}],
    [
      "Joined",
      { sortBy: "name", sortDir: "asc" },
      { sortBy: "joinedAt", sortDir: "asc" },
    ],
    ["Name", {}, { sortBy: "name", sortDir: "asc" }],
    [
      "Name",
      { sortBy: "name", sortDir: "asc" },
      { sortBy: "name", sortDir: "desc" },
    ],
    ["Name", { sortBy: "name", sortDir: "desc" }, {}],
    ["Email", {}, { sortBy: "email", sortDir: "asc" }],
    ["Role", {}, { sortBy: "role", sortDir: "asc" }],
    ["Status", {}, { sortBy: "status", sortDir: "asc" }],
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

  it.each([
    ["Name", "name"],
    ["Email", "email"],
    ["Role", "role"],
    ["Status", "status"],
    ["Joined", "joinedAt"],
  ])(
    "the first click on %s is ascending also without rows",
    async (name, sortBy) => {
      const user = userEvent.setup();
      const other = sortBy === "name" ? "email" : "name";
      render(list({ items: [], filters: { search: "nobody", sortBy: other } }));

      await user.click(within(header(name)).getByRole("button"));

      expect(pushedParams()).toEqual({ sortBy, sortDir: "asc" });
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

  it("the column with Remove cannot be sorted", () => {
    render(list());

    const cells = screen.getAllByRole("columnheader");
    expect(within(cells[5]).queryByRole("button")).toBeNull();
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

describe("OrganizationMembers: pages", () => {
  it.each([
    ["en", "1–50 of 5,000"],
    ["pl", "1–50 z 5000"],
  ] as const)("in %s 5,000 members have the range %s", (locale, range) => {
    render(
      list({
        locale,
        page: {
          totalItems: 5000,
          totalPages: 100,
          currentPage: 1,
          pageSize: 50,
        },
      }),
    );

    expect(screen.getByText(range)).toBeInTheDocument();
  });

  it("the next page keeps the search, the filter and the order", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=a&status=suspended&sortBy=name&sortDir=asc";
    render(
      list({
        page: FIRST_OF_THREE,
        filters: {
          search: "a",
          status: "suspended",
          sortBy: "name",
          sortDir: "asc",
        },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(pushedParams()).toEqual({
      search: "a",
      status: "suspended",
      sortBy: "name",
      sortDir: "asc",
      page: "2",
    });
  });

  it("page 3 in the address of a list with two pages left shows page 2 and goes back to page 1", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=3";
    render(
      list({
        page: {
          totalItems: 100,
          totalPages: 2,
          currentPage: 2,
          pageSize: 50,
        },
        filters: { page: 3 },
      }),
    );

    expect(screen.getByText("51–100 of 100")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));

    expect(pushedParams()).toEqual({ page: "1" });
  });
});

describe("OrganizationMembers: hidden columns", () => {
  it("a column hidden in the menu is remembered under the key of the members list", async () => {
    const user = userEvent.setup();
    const { rerender } = render(list({ items: [ANN] }));

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("switch", { name: "Email" }));

    expect(window.localStorage.getItem("data-table:columns:members")).toBe(
      '{"email":false}',
    );
    rerender(list({ items: [BOB], filters: { page: 2 } }));
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(headers()).toEqual(["Name", "Role", "Status", "Joined", "Actions"]);
  });

  it("a remembered column is hidden when the page opens again", () => {
    window.localStorage.setItem("data-table:columns:members", '{"role":false}');

    render(list());

    expect(headers()).toEqual(["Name", "Email", "Status", "Joined", "Actions"]);
  });

  it("offers every column but the one with Remove", async () => {
    const user = userEvent.setup();
    render(list());

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await screen.findByRole("switch", { name: "Email" });

    expect(
      screen
        .getAllByRole("switch")
        .map((column) => column.getAttribute("aria-label")),
    ).toEqual(["Name", "Email", "Role", "Status", "Joined"]);
  });
});

describe("OrganizationMembers: a row action keeps the address", () => {
  it("a new role on page 2 of a search refreshes the list and goes nowhere", async () => {
    mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
    currentSearch.value = "page=2&search=ann";
    render(list({ items: [ANN], filters: { page: 2, search: "ann" } }));

    await makeAdmin("ann@acme.test");

    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    expect(mockUpdateMemberRole.mock.calls).toEqual([
      [{ memberId: "m-ann", role: "admin" }],
    ]);
    expect(stableRouter.push).not.toHaveBeenCalled();
    expect(stableRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("searchbox", { hidden: true })).toHaveValue("ann");
  });

  it("the current role chosen again changes nothing", async () => {
    const user = userEvent.setup();
    render(list({ items: [ANN] }));

    await user.click(roleSelectOf("ann@acme.test"));
    await user.click(await screen.findByRole("option", { name: "Member" }));

    expect(mockUpdateMemberRole).not.toHaveBeenCalled();
  });

  it("Remove on page 3 asks first, removes this member and goes nowhere", async () => {
    const user = userEvent.setup();
    mockRemoveMember.mockResolvedValue({ data: {}, error: null });
    currentSearch.value = "page=3";
    render(list({ items: [ANN], filters: { page: 3 } }));

    await user.click(removeButtonOf("ann@acme.test"));
    const dialog = await findQuestion(REMOVE_ANN);
    expect(within(dialog).getByRole("button", { name: "Remove" })).toHaveClass(
      "bg-destructive",
    );
    expect(removeButtonOf("ann@acme.test")).toBeEnabled();
    expect(mockRemoveMember).not.toHaveBeenCalled();
    await answerRemovalOf("ann@acme.test");

    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    expect(mockRemoveMember.mock.calls).toEqual([
      [{ memberIdOrEmail: "m-ann" }],
    ]);
    expect(stableRouter.push).not.toHaveBeenCalled();
    expect(stableRouter.replace).not.toHaveBeenCalled();
  });

  it("Remove without a confirmation removes nobody", async () => {
    const user = userEvent.setup();
    render(list({ items: [ANN] }));

    await user.click(removeButtonOf("ann@acme.test"));
    await answerRemovalOf("ann@acme.test", "Cancel");

    expect(mockRemoveMember).not.toHaveBeenCalled();
    expect(stableRouter.refresh).not.toHaveBeenCalled();
  });
});

describe("OrganizationMembers: state of a row", () => {
  it("a role change in progress blocks the row of Ann until it ends, and nobody else", async () => {
    let answer: (result: unknown) => void = () => {};
    mockUpdateMemberRole.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(list({ items: [ANN, BOB] }));

    await makeAdmin("ann@acme.test");

    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeDisabled());
    expect(removeButtonOf("ann@acme.test")).toBeDisabled();
    expect(roleSelectOf("bob@acme.test")).toBeEnabled();
    expect(removeButtonOf("bob@acme.test")).toBeEnabled();

    await act(async () => answer({ data: null, error: { message: "no" } }));

    expect(roleSelectOf("ann@acme.test")).toBeEnabled();
    expect(removeButtonOf("ann@acme.test")).toBeEnabled();
  });

  it("the end of a role change for Ann keeps the focus on the select of Bob", async () => {
    let answer: (result: unknown) => void = () => {};
    mockUpdateMemberRole.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(list({ items: [ANN, BOB] }));
    await makeAdmin("ann@acme.test");
    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeDisabled());
    const selectOfBob = roleSelectOf("bob@acme.test");
    act(() => selectOfBob.focus());

    await act(async () => answer({ data: {}, error: null }));

    expect(roleSelectOf("ann@acme.test")).toBeEnabled();
    expect(selectOfBob).toHaveFocus();
  });

  it("a role change in progress for Ann does not block Bob on the next page", async () => {
    mockUpdateMemberRole.mockReturnValue(new Promise(() => {}));
    const { rerender } = render(list({ items: [ANN] }));
    await makeAdmin("ann@acme.test");
    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeDisabled());

    rerender(list({ items: [BOB], filters: { page: 2 } }));

    expect(roleSelectOf("bob@acme.test")).toBeEnabled();
    expect(removeButtonOf("bob@acme.test")).toBeEnabled();
  });

  it("the open role list of Ann does not move to Bob on the next page", async () => {
    const user = userEvent.setup();
    const { rerender } = render(list({ items: [ANN] }));
    await user.click(roleSelectOf("ann@acme.test"));
    expect(await screen.findAllByRole("option")).toHaveLength(2);

    rerender(list({ items: [BOB], filters: { page: 2 } }));

    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(roleSelectOf("bob@acme.test")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(mockUpdateMemberRole).not.toHaveBeenCalled();
  });

  it("a row belongs to its member, not to its place in the table", () => {
    const { rerender } = render(list({ items: [ANN] }));
    const annRow = rowOf("ann@acme.test");

    rerender(list({ items: [BOB, ANN] }));
    expect(rowOf("ann@acme.test")).toBe(annRow);

    rerender(list({ items: [BOB], filters: { page: 2 } }));
    expect(rowOf("bob@acme.test")).not.toBe(annRow);
    expect(annRow).not.toBeInTheDocument();
  });

  it("a person who left and joined again has a new row", () => {
    const { rerender } = render(list({ items: [ANN] }));
    const oldRow = rowOf("ann@acme.test");

    rerender(list({ items: [{ ...ANN, memberId: "m-ann-again" }] }));

    expect(rowOf("ann@acme.test")).not.toBe(oldRow);
  });
});

describe("OrganizationMembers: Remove while the list is refreshing", () => {
  const REMOVED = { data: {}, error: null };

  function openSlowList(items: OrganizationMemberListItem[]) {
    const { Pages, arrive } = slowPages<Shown>(stableRouter);
    render(<Pages first={{ items }}>{(page) => list(page)}</Pages>);
    return arrive;
  }

  function clickRemoveOf(email: string) {
    const user = userEvent.setup();
    return act(() => user.click(removeButtonOf(email)));
  }

  async function removeAndWaitForTheRefresh(email: string) {
    await clickRemoveOf(email);
    await answerRemovalOf(email);
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
  }

  it("stays disabled after a successful removal, so a second click removes nobody", async () => {
    mockRemoveMember.mockResolvedValue(REMOVED);
    openSlowList([ANN, BOB]);

    await removeAndWaitForTheRefresh("ann@acme.test");

    expect(removeButtonOf("ann@acme.test")).toBeDisabled();
    expect(removeButtonOf("bob@acme.test")).toBeEnabled();
    await clickRemoveOf("ann@acme.test");
    expect(mockRemoveMember.mock.calls).toEqual([
      [{ memberIdOrEmail: "m-ann" }],
    ]);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("is enabled in the row of a changed role before the refreshed list arrives", async () => {
    mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
    const arrive = openSlowList([ANN, BOB]);

    await makeAdmin("ann@acme.test");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(roleSelectOf("ann@acme.test")).toBeEnabled());

    expect(roleSelectOf("ann@acme.test")).toHaveTextContent("Member");
    expect(removeButtonOf("ann@acme.test")).toBeEnabled();

    await arrive({ items: [{ ...ANN, role: "admin" }, BOB] });
    expect(roleSelectOf("ann@acme.test")).toHaveTextContent("Admin");
  });

  it("goes away with its row when the refreshed list arrives, and the others stay enabled", async () => {
    mockRemoveMember.mockResolvedValue(REMOVED);
    const arrive = openSlowList([ANN, BOB]);
    await removeAndWaitForTheRefresh("ann@acme.test");
    expect(removeButtonOf("ann@acme.test")).toBeDisabled();

    await arrive({ items: [BOB] });

    expect(screen.queryByRole("button", { name: "Remove Ann" })).toBeNull();
    expect(removeButtonOf("bob@acme.test")).toBeEnabled();
  });

  it("is enabled again when the refreshed list still has the row", async () => {
    mockRemoveMember.mockResolvedValue(REMOVED);
    const arrive = openSlowList([ANN, BOB]);
    await removeAndWaitForTheRefresh("ann@acme.test");
    expect(removeButtonOf("ann@acme.test")).toBeDisabled();

    await arrive({ items: [ANN, BOB] });

    await waitFor(() => expect(removeButtonOf("ann@acme.test")).toBeEnabled());
  });

  it("stays disabled for Ann when a removal of Bob is refused before the refreshed list arrives", async () => {
    mockRemoveMember
      .mockResolvedValueOnce(REMOVED)
      .mockResolvedValueOnce({ data: null, error: { code: "NO" } });
    openSlowList([ANN, BOB]);
    await removeAndWaitForTheRefresh("ann@acme.test");

    await clickRemoveOf("bob@acme.test");
    await answerRemovalOf("bob@acme.test");

    await waitFor(() => expect(mockRemoveMember).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(removeButtonOf("bob@acme.test")).toBeEnabled());
    expect(removeButtonOf("ann@acme.test")).toBeDisabled();
  });

  it.each([
    ["refused", () => Promise.resolve({ data: null, error: { code: "NO" } })],
    ["lost", () => Promise.reject(new Error("Failed to fetch"))],
  ])(
    "is enabled again at once after a removal that is %s, without a refresh",
    async (_label, result) => {
      mockRemoveMember.mockImplementation(result);
      openSlowList([ANN, BOB]);

      await clickRemoveOf("ann@acme.test");
      await answerRemovalOf("ann@acme.test");

      await waitFor(() => expect(mockRemoveMember).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(removeButtonOf("ann@acme.test")).toBeEnabled(),
      );
      expect(stableRouter.refresh).not.toHaveBeenCalled();
    },
  );

  it("stays enabled when the question is answered with Cancel", async () => {
    openSlowList([ANN, BOB]);

    await clickRemoveOf("ann@acme.test");
    await answerRemovalOf("ann@acme.test", "Cancel");

    expect(removeButtonOf("ann@acme.test")).toBeEnabled();
    expect(mockRemoveMember).not.toHaveBeenCalled();
  });
});

describe("OrganizationMembers: pending invitations next to the list", () => {
  it.each([
    ["on the first page", {}],
    [
      "on page 2",
      {
        page: { ...FIRST_OF_THREE, currentPage: 2 },
        filters: { page: 2 },
      },
    ],
    [
      "with a search that finds nobody",
      { items: [], filters: { search: "nobody" } },
    ],
    [
      "with the suspended filter",
      { items: [CID], filters: { status: "suspended" as const } },
    ],
  ])("are all shown %s and Cancel works", async (_label, shown: Shown) => {
    const user = userEvent.setup();
    mockCancelInvitation.mockResolvedValue({ data: {}, error: null });
    render(list({ ...shown, invitations: INVITATIONS }));

    expect(screen.getByText("Pending invitations")).toBeInTheDocument();
    expect(screen.getByText("first@new.test")).toBeInTheDocument();
    const second = screen.getByText("second@new.test").closest("li");
    await user.click(within(second as HTMLElement).getByText("Cancel"));

    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    expect(mockCancelInvitation.mock.calls).toEqual([
      [{ invitationId: "inv-2" }],
    ]);
    expect(stableRouter.push).not.toHaveBeenCalled();
  });
});

describe("OrganizationMembers: waiting for the next page", () => {
  const actions: [
    string,
    (user: ReturnType<typeof userEvent.setup>) => Promise<void>,
  ][] = [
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
        <Pages
          first={{
            items: [ANN],
            page: FIRST_OF_THREE,
            invitations: INVITATIONS,
          }}
        >
          {(page) => list(page)}
        </Pages>,
      );
      expect(isBusy(table())).toBe(false);
      expect(isDimmed(table())).toBe(false);

      await act(() => perform(user));

      expect(rowOf("ann@acme.test")).toBeInTheDocument();
      expect(isBusy(table())).toBe(true);
      expect(isDimmed(table())).toBe(true);
      expect(isBusy(screen.getByRole("searchbox"))).toBe(false);
      expect(isBusy(screen.getByText("first@new.test"))).toBe(false);

      await arrive({ items: [BOB], page: FIRST_OF_THREE });

      expect(rowOf("bob@acme.test")).toBeInTheDocument();
      expect(isBusy(table())).toBe(false);
      expect(isDimmed(table())).toBe(false);
    },
  );
});

const LONG_NAME =
  "Maximiliana Alexandra von Hohenstein-Wittgenstein zu Lichtenberg";
const LONG_EMAIL =
  "maximiliana.alexandra.von.hohenstein-wittgenstein.zu.lichtenberg@acme.test";

describe("OrganizationMembers: a table that fits the window", () => {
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
    ).toEqual(["Name", "Email", "Role", "Status", "Joined", "Actions"]);
    const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
    expect(cells).toHaveLength(6);
    expect(cells[0]).toHaveAccessibleName(/^A\s*Ann$/);
    expect(cells[1]).toHaveAccessibleName("ann@acme.test");
  });

  it.each<ScreenWidth>(["phone", "tablet"])(
    "on a %s the email is under the name and the columns Email, Status and Joined are not shown",
    (width) => {
      restoreWidth = showOn(width);
      render(list({ items: [ANN] }));

      expect(
        screen.getAllByRole("columnheader").map((cell) => cell.textContent),
      ).toEqual(["Name", "Role", "Actions"]);
      const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
      expect(cells).toHaveLength(3);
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
    ).toEqual(["Name", "Role", "Status", "Joined", "Actions"]);
    const cells = within(rowOf("ann@acme.test")).getAllByRole("cell");
    expect(cells).toHaveLength(5);
    expect(cells[0]).toHaveAccessibleName(/^A\s*Ann\s*ann@acme\.test$/);
    expect(cells[2]).toHaveAccessibleName("Active");
    expect(cells[3]).toHaveAccessibleName("1/2/26");
  });

  it.each<[ScreenWidth, "en" | "pl", RegExp, RegExp]>([
    [
      "phone",
      "en",
      /^Cid\s*cid@acme\.test\s*Suspended$/,
      /^Ann\s*ann@acme\.test$/,
    ],
    [
      "tablet",
      "en",
      /^Cid\s*cid@acme\.test\s*Suspended$/,
      /^Ann\s*ann@acme\.test$/,
    ],
    [
      "phone",
      "pl",
      /^Cid\s*cid@acme\.test\s*Zawieszony$/,
      /^Ann\s*ann@acme\.test$/,
    ],
  ])(
    "on a %s in %s the name cell has no avatar, and only a suspended member has a status there, after the email",
    (width, locale, suspended, active) => {
      restoreWidth = showOn(width);
      render(list({ locale, items: [CID, ANN] }));

      const [ofCid] = within(rowOf("cid@acme.test")).getAllByRole("cell");
      const [ofAnn] = within(rowOf("ann@acme.test")).getAllByRole("cell");
      expect(ofCid).toHaveAccessibleName(suspended);
      expect(ofAnn).toHaveAccessibleName(active);
    },
  );

  it.each<[ScreenWidth, number, RegExp]>([
    ["laptop", 2, /^C\s*Cid\s*cid@acme\.test$/],
    ["desktop", 3, /^C\s*Cid$/],
  ])(
    "on a %s a suspended member has the status in the Status column only",
    (width, statusColumn, name) => {
      restoreWidth = showOn(width);
      render(list({ items: [CID] }));

      const cells = within(rowOf("cid@acme.test")).getAllByRole("cell");
      expect(cells[0]).toHaveAccessibleName(name);
      expect(cells[statusColumn]).toHaveAccessibleName("Suspended");
    },
  );

  it.each<[ScreenWidth, "en" | "pl", string, string]>([
    ["phone", "en", "Remove Ann", "Remove"],
    ["tablet", "en", "Remove Ann", "Remove"],
    ["phone", "pl", "Usuń: Ann", "Usuń"],
  ])(
    "on a %s in %s the button %s shows an icon instead of the text %s",
    (width, locale, name, text) => {
      restoreWidth = showOn(width);
      render(list({ locale, items: [ANN] }));

      const button = screen.getByRole("button", { name });
      expect(within(button).getByText(text)).not.toBeVisible();
      expect(button.querySelector("svg")).toBeVisible();
    },
  );

  it.each<ScreenWidth>(["laptop", "desktop"])(
    "on a %s the button Remove Ann shows the text and no icon",
    (width) => {
      restoreWidth = showOn(width);
      render(list({ items: [ANN] }));

      const button = screen.getByRole("button", { name: "Remove Ann" });
      expect(within(button).getByText("Remove")).toBeVisible();
      for (const icon of button.querySelectorAll("svg")) {
        expect(icon).not.toBeVisible();
      }
    },
  );

  it("on a phone the column menu still has the columns Email, Status and Joined", async () => {
    restoreWidth = showOn("phone");
    const user = userEvent.setup();
    render(list({ items: [ANN] }));

    await user.click(screen.getByRole("button", { name: "Columns" }));

    for (const name of ["Email", "Status", "Joined"]) {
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

describe("OrganizationMembers: the pressed status button", () => {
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

describe("OrganizationMembers: names for screen readers", () => {
  it.each([
    ["en", "Actions", "Remove", "Remove Ann", "Remove Bob"],
    ["pl", "Akcje", "Usuń", "Usuń: Ann", "Usuń: Bob"],
  ] as const)(
    "in %s the last header is %s for screen readers only and the button %s is named with its person",
    (locale, actions, remove, removeAnn, removeBob) => {
      render(list({ locale }));

      const headerCell = screen.getByRole("columnheader", { name: actions });
      expect(headerCell.nextElementSibling).toBeNull();
      expect(within(headerCell).getByText(actions)).toHaveClass("sr-only");
      const ann = screen.getByRole("button", { name: removeAnn });
      const bob = screen.getByRole("button", { name: removeBob });
      expect(rowOf("ann@acme.test")).toContainElement(ann);
      expect(rowOf("bob@acme.test")).toContainElement(bob);
      expect(ann.textContent).toBe(remove);
      expect(bob.textContent).toBe(remove);
    },
  );

  it("in pl the column menu calls the first column Imię i nazwisko", async () => {
    const user = userEvent.setup();
    render(list({ locale: "pl" }));

    await user.click(screen.getByRole("button", { name: "Kolumny" }));

    expect(
      await screen.findByRole("switch", { name: "Imię i nazwisko" }),
    ).toBeInTheDocument();
  });
});

describe("OrganizationMembers: the invite card", () => {
  it("is above the members with its form and the pending invitations", () => {
    render(list({ invitations: INVITATIONS }));

    expect(screen.getByRole("heading", { name: "Acme" })).toAppearBefore(
      screen.getByText("Invite someone"),
    );
    expect(screen.getByText("Invite someone")).toAppearBefore(
      screen.getByRole("button", { name: "Send invitation" }),
    );
    expect(
      screen.getByRole("button", { name: "Send invitation" }),
    ).toAppearBefore(screen.getByText("second@new.test"));
    expect(screen.getByText("second@new.test")).toAppearBefore(
      screen.getByRole("heading", { name: "Members" }),
    );
    expect(screen.getByRole("heading", { name: "Members" })).toAppearBefore(
      table(),
    );
  });

  it("has a title that can take the focus but is not a Tab stop", () => {
    render(list({ invitations: INVITATIONS }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Invite someone" }),
    ).toHaveAttribute("tabindex", "-1");
  });
});

describe("OrganizationMembers: the focus after a row action", () => {
  let restoreFocusRules = () => {};

  beforeEach(() => {
    restoreFocusRules = focusLikeABrowser();
  });

  afterEach(() => {
    restoreFocusRules();
  });

  function answerLater(action: typeof mockRemoveMember) {
    const answer: { give: (result: unknown) => void } = { give: () => {} };
    action.mockReturnValue(
      new Promise((resolve) => {
        answer.give = resolve;
      }),
    );
    return answer;
  }

  async function pressRemoveOf(email: string, answer = "Remove") {
    const user = userEvent.setup();
    act(() => removeButtonOf(email).focus());
    await user.keyboard("{Enter}");
    await answerRemovalOf(email, answer);
  }

  function focusedPartWithTable(): Element {
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.contains(table())) {
      throw new Error(`the focus is on ${focused?.outerHTML.slice(0, 200)}`);
    }
    return focused;
  }

  it("a changed role gives the focus back to the select of this row", async () => {
    mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
    const { rerender } = render(list());

    await makeAdmin("bob@acme.test");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ items: [OLGA, ANN, { ...BOB, role: "admin" }] }));

    await expectFocusToSettleOn(() => roleSelectOf("bob@acme.test"));
    expect(roleSelectOf("bob@acme.test")).toHaveTextContent("Admin");
  });

  it("a refused role gives the focus back to the select of this row", async () => {
    const answer = answerLater(mockUpdateMemberRole);
    render(list());

    await makeAdmin("bob@acme.test");
    await waitFor(() => expect(roleSelectOf("bob@acme.test")).toBeDisabled());
    await act(async () => answer.give({ data: null, error: { code: "NO" } }));

    await expectFocusToSettleOn(() => roleSelectOf("bob@acme.test"));
  });

  it.each([
    ["the first", "the next row", [ANN, BOB, CID], ANN, [BOB, CID], BOB],
    ["the middle one", "the next row", [ANN, BOB, CID], BOB, [ANN, CID], CID],
    ["the last", "the previous row", [ANN, BOB, CID], CID, [ANN, BOB], BOB],
    [
      "the one before an owner",
      "the next row with a select",
      [ANN, OLGA, BOB],
      ANN,
      [OLGA, BOB],
      BOB,
    ],
  ])(
    "a new role that moves %s to another page moves the focus to the select of %s",
    async (_place, _target, items, changed, left, target) => {
      const filters = { sortBy: "role", sortDir: "desc" } as const;
      mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
      const { rerender } = render(list({ items, filters }));

      await makeAdmin(changed.email);
      await waitFor(() =>
        expect(stableRouter.refresh).toHaveBeenCalledTimes(1),
      );
      rerender(list({ items: left, filters }));

      await expectFocusToSettleOn(() => roleSelectOf(target.email));
    },
  );

  it("a new role that leaves no select on the page moves the focus to the named table area", async () => {
    const filters = { sortBy: "role", sortDir: "desc" } as const;
    mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
    const { rerender } = render(list({ items: [OLGA, ANN], filters }));

    await makeAdmin("ann@acme.test");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ items: [OLGA], filters }));

    await expectFocusToSettleOn(() =>
      screen.getByRole("region", { name: "Members" }),
    );
  });

  it("a removal whose row is still in the refreshed list gives the focus back to its button", async () => {
    mockRemoveMember.mockResolvedValue({ data: {}, error: null });
    const { rerender } = render(list());

    await pressRemoveOf("ann@acme.test");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list());

    await expectFocusToSettleOn(() => removeButtonOf("ann@acme.test"));
  });

  it.each([
    ["the first of two", "the next one", [ANN, BOB], ANN, BOB],
    ["the middle of three", "the next one", [ANN, BOB, CID], BOB, CID],
    ["the last", "the previous one", [ANN, BOB, CID], CID, BOB],
    [
      "the one before an owner",
      "the next one that can be removed",
      [ANN, OLGA, BOB],
      ANN,
      BOB,
    ],
    [
      "the one before a last owner",
      "the previous one",
      [ANN, BOB, OLGA],
      BOB,
      ANN,
    ],
  ])(
    "removing %s moves the focus to Remove of %s",
    async (_place, _target, items, removed, target) => {
      mockRemoveMember.mockResolvedValue({ data: {}, error: null });
      const { rerender } = render(list({ items }));

      await pressRemoveOf(removed.email);
      await waitFor(() =>
        expect(stableRouter.refresh).toHaveBeenCalledTimes(1),
      );
      rerender(list({ items: items.filter((item) => item !== removed) }));

      await expectFocusToSettleOn(() => removeButtonOf(target.email));
    },
  );

  it.each([
    ["nobody left to remove", { items: [OLGA, ANN] }, { items: [OLGA] }],
    [
      "nobody left in the search",
      { items: [ANN], filters: { search: "ann" } },
      { items: [], filters: { search: "ann" } },
    ],
  ])(
    "removing Ann with %s moves the focus to the named table area",
    async (_label, before: Shown, after: Shown) => {
      mockRemoveMember.mockResolvedValue({ data: {}, error: null });
      const { rerender } = render(list(before));

      await pressRemoveOf("ann@acme.test");
      await waitFor(() =>
        expect(stableRouter.refresh).toHaveBeenCalledTimes(1),
      );
      rerender(list(after));

      await waitFor(() => focusedPartWithTable());
      expect(focusedPartWithTable()).toHaveAccessibleName("Members");
      expect(focusedPartWithTable()).toHaveAttribute("tabindex", "-1");
      expect(focusedPartWithTable()).not.toContainElement(
        screen.getByRole("searchbox"),
      );
    },
  );

  it("the focus that comes back to a button does not scroll the page", async () => {
    const answer = answerLater(mockRemoveMember);
    render(list());
    await pressRemoveOf("ann@acme.test");
    await waitFor(() => expect(removeButtonOf("ann@acme.test")).toBeDisabled());
    await waitFor(() => expect(document.body).toHaveFocus());
    const focus = vi.spyOn(removeButtonOf("ann@acme.test"), "focus");

    await act(async () => answer.give({ data: null, error: { code: "NO" } }));

    await expectFocusToSettleOn(() => removeButtonOf("ann@acme.test"));
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it("a cancelled removal leaves the focus on its button", async () => {
    render(list());

    await pressRemoveOf("ann@acme.test", "Cancel");

    await expectFocusToSettleOn(() => removeButtonOf("ann@acme.test"));
  });

  it.each([
    ["refused", () => Promise.resolve({ data: null, error: { code: "NO" } })],
    ["lost", () => Promise.reject(new Error("Failed to fetch"))],
  ])(
    "a removal that is %s gives the focus back to its button",
    async (_label, result) => {
      mockRemoveMember.mockImplementation(result);
      render(list());

      await pressRemoveOf("ann@acme.test");

      await waitFor(() => expect(mockRemoveMember).toHaveBeenCalledTimes(1));
      await expectFocusToSettleOn(() => removeButtonOf("ann@acme.test"));
    },
  );

  it("a removal that ends after the person went to the search leaves the focus there", async () => {
    const answer = answerLater(mockRemoveMember);
    const { rerender } = render(list());
    await pressRemoveOf("ann@acme.test");
    await waitFor(() => expect(mockRemoveMember).toHaveBeenCalledTimes(1));
    act(() => screen.getByRole("searchbox").focus());

    await act(async () => answer.give({ data: {}, error: null }));
    rerender(list({ items: [OLGA, BOB] }));

    await expectFocusToSettleOn(() => screen.getByRole("searchbox"));
  });

  it("a page that arrives long after a removal does not move the focus again", async () => {
    mockRemoveMember.mockResolvedValue({ data: {}, error: null });
    const { rerender } = render(list());
    await pressRemoveOf("ann@acme.test");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ items: [OLGA, BOB] }));
    await expectFocusToSettleOn(() => removeButtonOf("bob@acme.test"));

    act(() => (document.activeElement as HTMLElement).blur());
    rerender(list({ items: [CID], filters: { page: 2 } }));

    await expectFocusToSettleOn(() => document.body);
  });
});

describe("OrganizationMembers: the focus after cancelling an invitation", () => {
  const CANCELLED = { data: {}, error: null };
  const [FIRST, SECOND] = INVITATIONS;
  const THIRD: OrganizationInvitationRow = {
    ...SECOND,
    id: "inv-3",
    email: "third@new.test",
  };
  const THREE = [FIRST, SECOND, THIRD];

  let restoreFocusRules = () => {};

  beforeEach(() => {
    restoreFocusRules = focusLikeABrowser();
  });

  afterEach(() => {
    restoreFocusRules();
  });

  function cancelButtonOf(email: string): HTMLElement {
    return screen.getByRole("button", {
      name: `Cancel the invitation of ${email}`,
    });
  }

  async function pressEnterOn(button: HTMLElement) {
    const user = userEvent.setup();
    act(() => button.focus());
    await user.keyboard("{Enter}");
  }

  async function cancelWithKeyboard(button: HTMLElement) {
    mockCancelInvitation.mockResolvedValue(CANCELLED);
    await pressEnterOn(button);
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
  }

  it.each([
    ["the first", "the next one", FIRST, [SECOND, THIRD], SECOND],
    ["the middle one", "the next one", SECOND, [FIRST, THIRD], THIRD],
    ["the last", "the previous one", THIRD, [FIRST, SECOND], SECOND],
  ])(
    "cancelling %s of three moves the focus to Cancel of %s",
    async (_place, _target, cancelled, left, target) => {
      const { rerender } = render(list({ invitations: THREE }));

      await cancelWithKeyboard(cancelButtonOf(cancelled.email));
      rerender(list({ invitations: left }));

      await expectFocusToSettleOn(() => cancelButtonOf(target.email));
    },
  );

  it("an invitation that comes back as cancelled moves the focus to the next one too", async () => {
    const { rerender } = render(list({ invitations: THREE }));

    await cancelWithKeyboard(cancelButtonOf("first@new.test"));
    rerender(
      list({ invitations: [{ ...FIRST, status: "canceled" }, SECOND, THIRD] }),
    );

    expect(screen.queryByText("first@new.test")).toBeNull();
    await expectFocusToSettleOn(() => cancelButtonOf("second@new.test"));
  });

  it("two invitations cancelled one after the other end on the third one", async () => {
    const { rerender } = render(list({ invitations: THREE }));
    await cancelWithKeyboard(cancelButtonOf("first@new.test"));
    rerender(list({ invitations: [SECOND, THIRD] }));
    await expectFocusToSettleOn(() => cancelButtonOf("second@new.test"));

    await userEvent.setup().keyboard("{Enter}");
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(2));
    rerender(list({ invitations: [THIRD] }));

    await expectFocusToSettleOn(() => cancelButtonOf("third@new.test"));
    expect(mockCancelInvitation.mock.calls).toEqual([
      [{ invitationId: "inv-1" }],
      [{ invitationId: "inv-2" }],
    ]);
  });

  it.each([
    ["en", "Cancel the invitation of first@new.test", "Invite someone"],
    ["pl", "Anuluj zaproszenie dla first@new.test", "Zaproś osobę"],
  ] as const)(
    "in %s cancelling the only invitation moves the focus to the heading of the card",
    async (locale, cancel, heading) => {
      const { rerender } = render(list({ locale, invitations: [FIRST] }));

      await cancelWithKeyboard(screen.getByRole("button", { name: cancel }));
      rerender(list({ locale, invitations: [] }));

      await expectFocusToSettleOn(() =>
        screen.getByRole("heading", { level: 2, name: heading }),
      );
    },
  );

  it.each([
    ["refused", () => Promise.resolve({ data: null, error: { code: "NO" } })],
    ["lost", () => Promise.reject(new Error("Failed to fetch"))],
  ])(
    "a cancel that is %s keeps the focus on its button and does not move it later",
    async (_label, result) => {
      mockCancelInvitation.mockImplementation(result);
      const { rerender } = render(list({ invitations: THREE }));

      await pressEnterOn(cancelButtonOf("first@new.test"));

      await waitFor(() =>
        expect(mockCancelInvitation).toHaveBeenCalledTimes(1),
      );
      await expectFocusToSettleOn(() => cancelButtonOf("first@new.test"));
      expect(cancelButtonOf("first@new.test")).toBeEnabled();
      expect(stableRouter.refresh).not.toHaveBeenCalled();

      rerender(list({ invitations: [SECOND, THIRD] }));

      await expectFocusToSettleOn(() => document.body);
    },
  );

  it.each([
    ["another invitation is left", [SECOND]],
    ["no invitation is left", []],
  ])(
    "the focus stays in the email field when the person went there before the row left and %s",
    async (_label, left: OrganizationInvitationRow[]) => {
      const { rerender } = render(list({ invitations: [FIRST, ...left] }));
      await cancelWithKeyboard(cancelButtonOf("first@new.test"));
      const email = screen.getByRole("textbox", { name: "Email" });
      act(() => email.focus());

      rerender(list({ invitations: left }));

      await expectFocusToSettleOn(() => email);
    },
  );

  // WHY: a browser clicks the focused button on every keydown of Enter that is not prevented, also a repeated one;
  // jsdom never does and user-event does not set `repeat`.
  async function enterKeyDownOnFocused(repeat: boolean): Promise<boolean> {
    const focused = document.activeElement as HTMLElement;
    let allowed = false;
    await act(async () => {
      allowed = fireEvent.keyDown(focused, {
        key: "Enter",
        code: "Enter",
        repeat,
      });
      if (allowed) {
        fireEvent.click(focused);
      }
    });
    return allowed;
  }

  it.each(["first@new.test", "second@new.test", "third@new.test"])(
    "a repeated Enter on Cancel of %s is prevented and cancels nothing",
    async (email) => {
      mockCancelInvitation.mockResolvedValue(CANCELLED);
      render(list({ invitations: THREE }));
      act(() => cancelButtonOf(email).focus());

      const allowed = await enterKeyDownOnFocused(true);

      expect(allowed).toBe(false);
      expect(mockCancelInvitation).not.toHaveBeenCalled();
    },
  );

  it("a first press of Enter on Cancel is not prevented and cancels this invitation", async () => {
    mockCancelInvitation.mockResolvedValue(CANCELLED);
    render(list({ invitations: THREE }));
    act(() => cancelButtonOf("first@new.test").focus());

    const allowed = await enterKeyDownOnFocused(false);

    expect(allowed).toBe(true);
    expect(mockCancelInvitation.mock.calls).toEqual([
      [{ invitationId: "inv-1" }],
    ]);
  });

  it("a repeated Tab on Cancel is not prevented", () => {
    render(list({ invitations: THREE }));
    const button = cancelButtonOf("first@new.test");
    act(() => button.focus());

    const allowed = fireEvent.keyDown(button, {
      key: "Tab",
      code: "Tab",
      repeat: true,
    });

    expect(allowed).toBe(true);
  });

  it("a held Enter cancels one invitation and a new press after the release cancels the next one", async () => {
    mockCancelInvitation.mockResolvedValue(CANCELLED);
    const { rerender } = render(list({ invitations: THREE }));
    act(() => cancelButtonOf("first@new.test").focus());

    await enterKeyDownOnFocused(false);
    await waitFor(() => expect(stableRouter.refresh).toHaveBeenCalledTimes(1));
    rerender(list({ invitations: [SECOND, THIRD] }));
    await expectFocusToSettleOn(() => cancelButtonOf("second@new.test"));

    await enterKeyDownOnFocused(true);
    await enterKeyDownOnFocused(true);

    expect(mockCancelInvitation.mock.calls).toEqual([
      [{ invitationId: "inv-1" }],
    ]);
    expect(cancelButtonOf("second@new.test")).toHaveFocus();

    fireEvent.keyUp(cancelButtonOf("second@new.test"), {
      key: "Enter",
      code: "Enter",
    });
    await enterKeyDownOnFocused(false);

    expect(mockCancelInvitation.mock.calls).toEqual([
      [{ invitationId: "inv-1" }],
      [{ invitationId: "inv-2" }],
    ]);
  });
});
