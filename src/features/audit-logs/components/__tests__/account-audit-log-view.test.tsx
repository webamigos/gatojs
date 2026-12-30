import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import { isBusy, isDimmed, slowPages } from "@/test/slow-pages";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";
import type { AccountAuditLogRow } from "../../contracts/account-audit-log.types";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "tab=accounts" },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));
vi.mock("@/modules.client.generated", async () => ({
  clientModules: [
    (await import("../../module")).default,
    {
      key: "warehouse",
      nav: [],
      routePrefixes: [],
      auditActions: [{ action: "delivery.received", labelKey: "received" }],
    },
  ],
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { AccountAuditLogView } from "../account-audit-log-view";

type ViewProps = React.ComponentProps<typeof AccountAuditLogView>;

const REMOVED_ID = "01a27925-0900-7000-8000-000000000002";
const ANN = { id: "01a27925-0900-7000-8000-000000000001", name: "Ann" };
const ROOT = { id: "01a27925-0900-7000-8000-000000000003", name: "Root Admin" };
const SUPPORT = {
  id: "01a27925-0900-7000-8000-000000000009",
  name: "Support Admin",
};

function makeRow(
  overrides: Partial<AccountAuditLogRow> = {},
): AccountAuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-12-17T10:00:00Z"),
    action: "account.profile_updated",
    subject: ANN,
    actor: ANN,
    impersonator: null,
    oldData: null,
    newData: { fields: ["name"] },
    channel: "WEB",
    ...overrides,
  };
}

function viewTree(
  rows: AccountAuditLogRow[],
  {
    locale = "en",
    filters = {},
    totalItems = rows.length,
  }: {
    locale?: "en" | "pl";
    filters?: Partial<ViewProps["filters"]>;
    totalItems?: number;
  } = {},
) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={{
        ...(locale === "en" ? coreEn : corePl),
        "audit-logs": locale === "en" ? auditLogsEn : auditLogsPl,
        warehouse: { received: "Delivery received" },
      }}
    >
      <TimezoneProvider timezone="Europe/Warsaw">
        <AccountAuditLogView
          result={{
            items: rows,
            totalItems,
            totalPages: 1,
            currentPage: 1,
            pageSize: 25,
          }}
          filters={{ page: 1, pageSize: 25, tab: "accounts", ...filters }}
        />
      </TimezoneProvider>
    </TestIntlProvider>
  );
}

function renderView(...view: Parameters<typeof viewTree>) {
  return render(viewTree(...view));
}

function bodyRow(index = 0): HTMLElement {
  const row = screen.getAllByRole("row")[index + 1];
  expect(row).toBeDefined();
  return row;
}

function cellUnder(header: string): HTMLElement {
  const position = screen
    .getAllByRole("columnheader")
    .findIndex((cell) => cell.textContent === header);
  expect(position).toBeGreaterThanOrEqual(0);
  return within(bodyRow()).getAllByRole("cell")[position];
}

function pushedUrl(): URL {
  expect(stableRouter.push).toHaveBeenCalledTimes(1);
  return new URL(String(stableRouter.push.mock.calls[0][0]), "http://test");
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
  currentSearch.value = "tab=accounts";
});

describe("AccountAuditLogView rows", () => {
  it.each([
    ["en", "Global role changed", "Profile updated"],
    ["pl", "Zmieniono rolę globalną", "Zaktualizowano profil"],
  ] as const)(
    "labels the actions in %s and keeps the order of the result",
    (locale, first, second) => {
      renderView(
        [
          makeRow({
            id: "row-2",
            action: "user.role_changed",
            oldData: { role: "user" },
            newData: { role: "admin" },
          }),
          makeRow(),
        ],
        { locale },
      );

      expect(screen.getAllByRole("row")).toHaveLength(3);
      expect(bodyRow(0)).toHaveTextContent(first);
      expect(bodyRow(1)).toHaveTextContent(second);
    },
  );

  it.each([
    ["en", "No account changes yet"],
    ["pl", "Brak zmian kont"],
  ] as const)("without rows says in %s: %s", (locale, text) => {
    renderView([], { locale });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("does not show the empty text next to rows", () => {
    renderView([makeRow()]);

    expect(screen.queryByText("No account changes yet")).toBeNull();
  });

  it.each([
    ["en", "User", "Actor"],
    ["pl", "Użytkownik", "Autor"],
  ] as const)(
    "keeps the subject and the actor in their own columns in %s",
    (locale, subjectHeader, actorHeader) => {
      renderView([makeRow({ actor: ROOT })], { locale });

      const subject = within(cellUnder(subjectHeader));
      expect(subject.getByText("Ann")).toBeInTheDocument();
      expect(subject.queryByText("Root Admin")).toBeNull();
      expect(cellUnder(actorHeader)).toHaveTextContent(/^Root Admin$/);
    },
  );

  it("tells two people with one name apart by the id under the name", () => {
    renderView([
      makeRow(),
      makeRow({
        id: "row-2",
        subject: { id: "01a27925-0900-7000-8000-000000000004", name: "Ann" },
      }),
    ]);

    const first = within(bodyRow(0)).getByText(
      "01a27925-0900-7000-8000-000000000001",
    );
    const second = within(bodyRow(1)).getByText(
      "01a27925-0900-7000-8000-000000000004",
    );
    expect(first).toHaveClass("font-mono");
    expect(second).toHaveClass("font-mono");
    expect(within(cellUnder("User")).getByText(ANN.id)).toBe(first);
  });

  it.each([
    ["API", "API"],
    ["SYSTEM", "System"],
  ] as const)("marks a row of the channel %s with %s", (channel, badge) => {
    renderView([makeRow({ channel })]);

    expect(within(cellUnder("Action")).getByText(badge)).toBeInTheDocument();
  });

  it("puts no channel badge on a row made in the browser", () => {
    renderView([makeRow({ channel: "WEB" })]);

    expect(within(bodyRow()).queryByText("API")).toBeNull();
    expect(within(bodyRow()).queryByText("System")).toBeNull();
    expect(within(bodyRow()).queryByText("WEB")).toBeNull();
  });

  it("names the system when the row has no actor", () => {
    renderView([makeRow({ actor: null })]);

    expect(cellUnder("Actor")).toHaveTextContent(/^System$/);
  });

  it.each([
    ["en", "as Ann, by Support Admin"],
    ["pl", "jako Ann, przez Support Admin"],
  ] as const)("attributes an impersonated change in %s: %s", (locale, text) => {
    renderView([makeRow({ impersonator: SUPPORT })], { locale });

    expect(within(bodyRow()).getByText(text)).toBeInTheDocument();
  });

  it("names the impersonated actor, not the subject, in the attribution", () => {
    renderView([makeRow({ actor: ROOT, impersonator: SUPPORT })]);

    expect(
      within(bodyRow()).getByText("as Root Admin, by Support Admin"),
    ).toBeInTheDocument();
  });

  it.each([
    ["en", "as Ann, by 01a27925-0900-7000-8000-000000000009"],
    ["pl", "jako Ann, przez 01a27925-0900-7000-8000-000000000009"],
  ] as const)(
    "attributes a change by a removed impersonator to the stored id in %s: %s",
    (locale, text) => {
      renderView([makeRow({ impersonator: { id: SUPPORT.id, name: null } })], {
        locale,
      });

      expect(within(bodyRow()).getByText(text)).toBeInTheDocument();
    },
  );

  it("shows no attribution without an impersonator", () => {
    renderView([makeRow()]);

    expect(bodyRow()).not.toHaveTextContent("as Ann, by");
  });

  it("shows the date in the organization's timezone", () => {
    renderView([makeRow()], { locale: "pl" });

    expect(screen.getByText("17.12.2026, 11:00:00")).toBeInTheDocument();
  });
});

describe("AccountAuditLogView details", () => {
  it.each([
    ["en", "Changed fields: name"],
    ["pl", "Zmienione pola: name"],
  ] as const)("a profile row shows in %s: %s", (locale, text) => {
    renderView([makeRow()], { locale });

    expect(bodyRow()).toHaveTextContent(text);
  });

  it("lists every changed field", () => {
    renderView([makeRow({ newData: { fields: ["name", "image"] } })]);

    expect(bodyRow()).toHaveTextContent("Changed fields: name, image");
  });

  it.each([
    ["en", "reset", "Reset link", "Password change"],
    ["en", "change", "Password change", "Reset link"],
    ["pl", "reset", "Link resetujący", "Zmiana hasła"],
    ["pl", "change", "Zmiana hasła", "Link resetujący"],
  ] as const)(
    "a password row in %s with the method %s shows %s",
    (locale, method, text, otherText) => {
      renderView(
        [
          makeRow({
            action: "account.password_changed",
            newData: { method, otherSessionsRevoked: true },
          }),
        ],
        { locale },
      );

      expect(within(bodyRow()).getByText(text)).toBeInTheDocument();
      expect(within(bodyRow()).queryByText(otherText)).toBeNull();
    },
  );

  it("shows the removed id as the subject of a removal row", () => {
    renderView([
      makeRow({
        action: "user.removed",
        subject: null,
        actor: ROOT,
        newData: { userId: REMOVED_ID },
      }),
    ]);

    expect(bodyRow()).toHaveTextContent("User removed");
    expect(cellUnder("User")).toHaveTextContent(
      /^01a27925-0900-7000-8000-000000000002$/,
    );
    expect(within(bodyRow()).getAllByText(REMOVED_ID)).toHaveLength(1);
  });

  it("an empty list of changed fields shows no summary", () => {
    renderView([makeRow({ newData: { fields: [] } })]);

    expect(bodyRow()).toHaveTextContent("Profile updated");
    expect(bodyRow()).not.toHaveTextContent("Changed fields");
  });

  it("an empty removed id is shown as a missing subject", () => {
    renderView([
      makeRow({
        action: "user.removed",
        subject: null,
        actor: ROOT,
        newData: { userId: "" },
      }),
    ]);

    expect(cellUnder("User")).toHaveTextContent(/^-$/);
  });

  it("opens the values before and after a role change", async () => {
    const user = userEvent.setup();
    renderView([
      makeRow({
        action: "user.role_changed",
        oldData: { role: "user" },
        newData: { role: "admin" },
      }),
    ]);

    await user.click(bodyRow());

    expect(screen.getByText("Before").parentElement).toHaveTextContent(
      '"role": "user"',
    );
    expect(screen.getByText("After").parentElement).toHaveTextContent(
      '"role": "admin"',
    );
  });

  it.each([
    ["account.profile_updated", "Profile updated", null],
    ["account.profile_updated", "Profile updated", "text"],
    ["account.profile_updated", "Profile updated", {}],
    ["account.profile_updated", "Profile updated", { fields: "name" }],
    ["account.password_changed", "Password changed", null],
    ["account.password_changed", "Password changed", { method: "sso" }],
    ["user.removed", "User removed", null],
    ["user.removed", "User removed", { userId: 7 }],
  ])(
    "%s (%s) with the unexpected data %j still renders its row",
    (action, label, newData) => {
      renderView([makeRow({ action, subject: null, newData })]);

      expect(bodyRow()).toHaveTextContent(label);
      expect(bodyRow()).not.toHaveTextContent("undefined");
    },
  );
});

describe("AccountAuditLogView without rows to show", () => {
  it.each([
    [{ action: "user.removed" }],
    [{ subjectUserId: ANN.id }],
    [{ from: "2026-12-17" }],
    [{ to: "2026-12-17" }],
  ])("the filter %j without a match says No entries", (filters) => {
    renderView([], { filters });

    expect(screen.getByText("No entries")).toBeInTheDocument();
    expect(screen.queryByText("No account changes yet")).toBeNull();
  });

  it("a page past the end does not claim there are no changes", () => {
    currentSearch.value = "tab=accounts&page=9";
    renderView([], { filters: { page: 9 }, totalItems: 2 });

    expect(screen.getByText("No entries")).toBeInTheDocument();
    expect(screen.queryByText("No account changes yet")).toBeNull();
  });
});

describe("AccountAuditLogView filters", () => {
  it.each([
    ["en", "Action", "All", "User removed"],
    ["pl", "Akcja", "Wszystkie", "Użytkownik usunięty"],
  ] as const)(
    "names the action filter in %s: %s, with and without a chosen action",
    (locale, name, all, chosen) => {
      renderView([], { locale });
      expect(screen.getByRole("combobox", { name })).toHaveValue("");
      expect(screen.getByRole("combobox", { name })).toHaveAttribute(
        "placeholder",
        all,
      );
      cleanup();

      renderView([], { locale, filters: { action: "user.removed" } });
      expect(screen.getByRole("combobox", { name })).toHaveValue(chosen);
    },
  );

  it("shows the filtered days in the date fields", () => {
    currentSearch.value = "tab=accounts&from=2026-10-29&to=2026-10-30";
    renderView([], { filters: { from: "2026-10-29", to: "2026-10-30" } });

    expect(screen.getByLabelText("From")).toHaveValue("10/29/2026");
    expect(screen.getByLabelText("To")).toHaveValue("10/30/2026");
  });

  it("leaves the date fields empty for a refused day in the address", () => {
    currentSearch.value = "tab=accounts&from=2026-02-30&to=2026-02-30";
    renderView([]);

    expect(screen.getByLabelText("From")).toHaveValue("");
    expect(screen.getByLabelText("To")).toHaveValue("");
  });

  it.each([
    [{ action: "user.removed" }],
    [{ from: "2026-12-17" }],
    [{ to: "2026-12-17" }],
  ])("offers to clear the only filter %j", (filters) => {
    renderView([], { filters });

    expect(
      screen.getByRole("button", { name: "Clear filters" }),
    ).toBeInTheDocument();
  });

  it("offers nothing to clear without a filter", () => {
    renderView([makeRow()], { filters: { page: 2 } });

    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it.each([
    [
      "en",
      [
        "Global role changed",
        "New backup codes created",
        "Password changed",
        "Password reset link sent",
        "Profile updated",
        "Sessions revoked",
        "Signed in with a backup code",
        "Two-factor authentication reset",
        "Two-factor authentication turned off",
        "Two-factor authentication turned on",
        "User removed",
        "User restored",
        "User suspended",
      ],
    ],
    [
      "pl",
      [
        "Konto odwieszone",
        "Konto zawieszone",
        "Sesje unieważnione",
        "Utworzono nowe kody zapasowe",
        "Użytkownik usunięty",
        "Wyłączono uwierzytelnianie dwuskładnikowe",
        "Wysłano link do resetu hasła",
        "Włączono uwierzytelnianie dwuskładnikowe",
        "Zaktualizowano profil",
        "Zalogowano kodem zapasowym",
        "Zmieniono hasło",
        "Zmieniono rolę globalną",
        "Zresetowano uwierzytelnianie dwuskładnikowe",
      ],
    ],
  ] as const)(
    "offers only account actions in the action filter in %s",
    async (locale, expected) => {
      const user = userEvent.setup();
      renderView([], { locale });

      await user.click(screen.getByRole("combobox"));
      const options = await screen.findAllByRole("option");

      expect(options).toHaveLength(13);
      expect(new Set(options.map((option) => option.textContent))).toEqual(
        new Set(expected),
      );
    },
  );

  it("picking an action stays on the accounts tab and drops the page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&page=3";
    renderView([], { filters: { page: 3 } });

    await user.click(screen.getByRole("combobox"));
    await user.click(
      await screen.findByRole("option", { name: "Global role changed" }),
    );

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tab: "accounts",
      action: "user.role_changed",
    });
  });

  it("Clear in the action filter stays on the accounts tab and drops the page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&action=user.removed&page=2";
    renderView([], { filters: { action: "user.removed", page: 2 } });

    await user.click(screen.getByRole("button", { name: "Clear" }));

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(Object.fromEntries(url.searchParams)).toEqual({ tab: "accounts" });
  });

  it.each([
    ["From", "from"],
    ["To", "to"],
  ])(
    "the date %s goes once to the first page of the accounts tab and keeps the action",
    async (label, key) => {
      const user = userEvent.setup();
      currentSearch.value = "tab=accounts&page=3&action=user.removed";
      renderView([], { filters: { page: 3, action: "user.removed" } });

      await user.type(screen.getByLabelText(label), "12/17/2026");
      expect(stableRouter.push).not.toHaveBeenCalled();
      await user.tab();

      const url = pushedUrl();
      expect(url.pathname).toBe("/audit-log");
      expect(Object.fromEntries(url.searchParams)).toEqual({
        tab: "accounts",
        action: "user.removed",
        [key]: "2026-12-17",
      });
    },
  );

  it("another first date replaces the old one in the address", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&from=2026-12-01";
    renderView([], { filters: { from: "2026-12-01" } });

    await user.clear(screen.getByLabelText("From"));
    await user.type(screen.getByLabelText("From"), "12/17/2026");
    await user.tab();

    expect(stableRouter.push.mock.calls).toEqual([
      ["/audit-log?tab=accounts&from=2026-12-17"],
    ]);
  });

  it("a page that comes late keeps the given first date and the last date being typed", async () => {
    const user = userEvent.setup();
    const { rerender } = renderView([]);
    await user.type(screen.getByLabelText("From"), "12/17/2026");
    await user.tab();
    expect(screen.getByLabelText("From")).toHaveValue("12/17/2026");
    await user.type(screen.getByLabelText("To"), "20.1");

    rerender(viewTree([], { filters: { from: "2026-12-17" } }));
    expect(screen.getByLabelText("To")).toHaveValue("20.1");
    expect(screen.getByLabelText("To")).toHaveFocus();

    rerender(
      viewTree([], {
        filters: { from: "2026-12-17", action: "user.removed" },
      }),
    );
    expect(screen.getByLabelText("From")).toHaveValue("12/17/2026");
    expect(screen.getByLabelText("To")).toHaveValue("20.1");
    expect(screen.getByLabelText("To")).toHaveFocus();
  });

  it("two corrected dates go to the address at once", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&to=2026-12-10";
    renderView([], { filters: { to: "2026-12-10" } });

    await user.type(screen.getByLabelText("From"), "12/11/2026");
    await user.tab();
    expect(
      screen.getByText("The first day is after the last one"),
    ).toBeVisible();
    expect(stableRouter.push).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("To"));
    await user.type(screen.getByLabelText("To"), "12/20/2026");
    await user.tab();

    expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
      tab: "accounts",
      from: "2026-12-11",
      to: "2026-12-20",
    });
  });

  it.each([
    ["From", "from"],
    ["To", "to"],
  ])(
    "deleting the only date, %s, leaves only the tab in the address",
    async (label, key) => {
      const user = userEvent.setup();
      currentSearch.value = `tab=accounts&${key}=2026-12-17&page=2`;
      renderView([], { filters: { page: 2, [key]: "2026-12-17" } });

      await user.clear(screen.getByLabelText(label));
      await user.tab();

      expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
        tab: "accounts",
      });
    },
  );

  it("groups the dates under the name of the date column", () => {
    renderView([]);

    const group = screen.getByRole("group", { name: "Date" });
    expect(group).toContainElement(screen.getByLabelText("From"));
    expect(group).toContainElement(screen.getByLabelText("To"));
  });

  it("clearing the filters also empties a wrong date", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&action=user.removed";
    renderView([], { filters: { action: "user.removed" } });
    await user.type(screen.getByLabelText("To"), "4.3.26");
    await user.tab();
    expect(screen.getByLabelText("To")).toBeInvalid();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
      tab: "accounts",
    });
    expect(screen.getByLabelText("From")).toHaveValue("");
    expect(screen.getByLabelText("To")).toHaveValue("");
    expect(screen.getByLabelText("To")).not.toBeInvalid();
    expect(screen.queryByText(/^Enter a date such as/)).toBeNull();
  });

  it("clearing the filters stays on the accounts tab", async () => {
    const user = userEvent.setup();
    currentSearch.value = `tab=accounts&action=user.removed&subjectUserId=${ANN.id}&page=2`;
    renderView([], {
      filters: { action: "user.removed", subjectUserId: ANN.id, page: 2 },
    });

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(Object.fromEntries(url.searchParams)).toEqual({ tab: "accounts" });
  });

  it("offers to clear a subject filter that came from the address", () => {
    renderView([], { filters: { subjectUserId: ANN.id } });

    expect(
      screen.getByRole("button", { name: "Clear filters" }),
    ).toBeInTheDocument();
  });

  it("the next page keeps the tab and the filters", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&action=account.profile_updated";
    renderView([makeRow()], {
      filters: { action: "account.profile_updated" },
      totalItems: 30,
    });

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
      tab: "accounts",
      action: "account.profile_updated",
      page: "2",
    });
  });

  it("changing the page size keeps the tab and the filters and drops the page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "tab=accounts&action=account.profile_updated&page=2";
    renderView([makeRow()], {
      filters: { action: "account.profile_updated", page: 2 },
      totalItems: 60,
    });

    await user.click(
      screen.getByRole("combobox", { name: "Entries per page" }),
    );
    await user.click(await screen.findByRole("option", { name: "50" }));

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tab: "accounts",
      action: "account.profile_updated",
      pageSize: "50",
    });
  });
});

describe("AccountAuditLogView column choice", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("has one Columns button, in the filter card and not in the card of the table", () => {
    renderView([makeRow()]);

    const columns = screen.getByRole("button", { name: "Columns" });
    const filters = screen
      .getByLabelText("Action")
      .closest('[data-slot="card"]');
    expect(filters).toContainElement(columns);
    expect(screen.getByLabelText("Action")).toAppearBefore(columns);
    expect(filters).not.toContainElement(screen.getByRole("table"));
    expect(
      screen.getByRole("table").closest('[data-slot="card"]'),
    ).toBeInTheDocument();
  });

  it("hides a column and stores the choice under audit-log-accounts", async () => {
    const user = userEvent.setup();
    renderView([makeRow()]);
    expect(
      screen.getByRole("columnheader", { name: "Actor" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("switch", { name: "Actor" }));

    expect(
      screen.queryByRole("columnheader", { name: "Actor" }),
    ).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem("data-table:columns:audit-log-accounts"),
    ).toBe('{"actor":false}');
  });

  it("starts with the stored choice", () => {
    window.localStorage.setItem(
      "data-table:columns:audit-log-accounts",
      '{"actor":false}',
    );

    renderView([makeRow()]);

    expect(
      screen.queryByRole("columnheader", { name: "Actor" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "User" }),
    ).toBeInTheDocument();
  });

  it("has no Columns button without results", () => {
    renderView([]);

    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });
});

describe("AccountAuditLogView: waiting for the next page", () => {
  type Result = ViewProps["result"];
  const actions: [
    string,
    (user: ReturnType<typeof userEvent.setup>) => Promise<void>,
  ][] = [
    [
      "cleared filters",
      (user) =>
        user.click(screen.getByRole("button", { name: "Clear filters" })),
    ],
    [
      "the next page",
      (user) => user.click(screen.getByRole("button", { name: "Next" })),
    ],
  ];

  const OLD: Result = {
    items: [makeRow({ subject: { ...ANN, name: "Old Person" } })],
    totalItems: 60,
    totalPages: 3,
    currentPage: 1,
    pageSize: 25,
  };
  const NEW: Result = {
    ...OLD,
    items: [makeRow({ subject: { ...ANN, name: "New Person" } })],
  };

  function tree(result: Result) {
    return (
      <TestIntlProvider
        locale="en"
        messages={{ ...coreEn, "audit-logs": auditLogsEn }}
      >
        <AccountAuditLogView
          result={result}
          filters={{
            page: 1,
            pageSize: 25,
            tab: "accounts",
            action: "account.profile_updated",
          }}
        />
      </TestIntlProvider>
    );
  }

  it.each(actions)(
    "after %s the table is busy and dimmed until the page arrives",
    async (_label, perform) => {
      const user = userEvent.setup();
      const { Pages, arrive } = slowPages<Result>(stableRouter);
      render(<Pages first={OLD}>{(result) => tree(result)}</Pages>);
      expect(isBusy(screen.getByRole("table"))).toBe(false);
      expect(isDimmed(screen.getByRole("table"))).toBe(false);

      await act(() => perform(user));

      expect(screen.getByText("Old Person")).toBeInTheDocument();
      expect(isBusy(screen.getByRole("table"))).toBe(true);
      expect(isDimmed(screen.getByRole("table"))).toBe(true);

      await arrive(NEW);

      expect(screen.getByText("New Person")).toBeInTheDocument();
      expect(isBusy(screen.getByRole("table"))).toBe(false);
      expect(isDimmed(screen.getByRole("table"))).toBe(false);
    },
  );

  it("the text of an empty list is busy and dimmed too", async () => {
    const user = userEvent.setup();
    const { Pages, arrive } = slowPages<Result>(stableRouter);
    render(
      <Pages first={{ ...OLD, items: [], totalItems: 0 }}>
        {(result) => tree(result)}
      </Pages>,
    );
    expect(isBusy(screen.getByText("No entries"))).toBe(false);
    expect(isDimmed(screen.getByText("No entries"))).toBe(false);

    await act(() =>
      user.click(screen.getByRole("button", { name: "Clear filters" })),
    );

    expect(isBusy(screen.getByText("No entries"))).toBe(true);
    expect(isDimmed(screen.getByText("No entries"))).toBe(true);

    await arrive(NEW);

    expect(isBusy(screen.getByRole("table"))).toBe(false);
  });
});
