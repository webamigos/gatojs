import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { TestIntlProvider } from "@/test/intl";
import { isBusy, isDimmed, slowPages } from "@/test/slow-pages";
import coreMessages from "@/app/messages/pl.json";
import auditLogsPl from "../../i18n/pl.json";
import type { PaginatedResult } from "@/shared/types/common";
import type {
  AuditLogFilters,
  AuditLogRow,
} from "../../contracts/audit-log.types";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));
vi.mock("@/modules.client.generated", () => ({
  clientModules: [
    {
      key: "audit-logs",
      nav: [],
      routePrefixes: [],
      auditActions: [
        { action: "member.invited", labelKey: "action-member-invited" },
      ],
    },
  ],
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { AuditLogView } from "../audit-log-view";

const messages = { ...coreMessages, "audit-logs": auditLogsPl };

const FILTERS: AuditLogFilters = {
  page: 1,
  pageSize: 25,
  sortBy: "createdAt",
  sortDir: "desc",
};

function makeRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-10-29T10:00:00Z"),
    action: "member.invited",
    entityType: "member",
    entityId: "m1",
    actor: { id: "u1", name: "Jan Kowalski", email: "jan@firma.pl" },
    oldData: null,
    newData: null,
    channel: "WEB",
    serviceMode: false,
    impersonatedBy: null,
    ...overrides,
  };
}

function renderView(rows: AuditLogRow[]) {
  const result: PaginatedResult<AuditLogRow> = {
    items: rows,
    totalItems: rows.length,
    totalPages: 1,
    currentPage: 1,
    pageSize: 25,
  };
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <AuditLogView result={result} filters={FILTERS} selectedActor={null} />
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  currentSearch.value = "";
});

describe("AuditLogView", () => {
  it("pokazuje etykietę z i18n dla zadeklarowanej akcji member.invited", () => {
    renderView([makeRow({ action: "member.invited" })]);

    expect(screen.getAllByText("Zaproszenie członka").length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText("member.invited")).toBeNull();
  });

  it("pokazuje surowy action, gdy akcja nie ma deklaracji", () => {
    renderView([makeRow({ action: "delivery.received" })]);

    expect(screen.getByText("delivery.received")).toBeInTheDocument();
  });

  it("oznacza wpis z trybu serwisowego", () => {
    renderView([makeRow({ serviceMode: true })]);

    expect(screen.getByText(/tryb serwisowy/i)).toBeInTheDocument();
  });

  it("nie oznacza trybu serwisowego dla zwykłego wpisu", () => {
    renderView([makeRow({ serviceMode: false })]);

    expect(screen.queryByText(/tryb serwisowy/i)).toBeNull();
  });

  it("oznacza wpis z kanału API", () => {
    renderView([makeRow({ channel: "API" })]);

    expect(screen.getByText("API")).toBeInTheDocument();
  });

  it("nie oznacza API dla wpisu z kanału WEB", () => {
    renderView([makeRow({ channel: "WEB" })]);

    expect(screen.queryByText("API")).toBeNull();
  });

  it("pokazuje autora wpisu", () => {
    renderView([makeRow()]);

    expect(screen.getAllByText(/Jan Kowalski/).length).toBeGreaterThan(0);
  });

  it.each([
    ["entityType", "Typ obiektu", "delivery"],
    ["entityId", "Identyfikator obiektu", "123"],
  ] as const)(
    "po wyczyszczeniu filtra %s pole jest puste",
    (key, label, value) => {
      const emptyResult: PaginatedResult<AuditLogRow> = {
        items: [],
        totalItems: 0,
        totalPages: 1,
        currentPage: 1,
        pageSize: 25,
      };
      const tree = (filters: AuditLogFilters) => (
        <TestIntlProvider locale="pl" messages={messages}>
          <AuditLogView
            result={emptyResult}
            filters={filters}
            selectedActor={null}
          />
        </TestIntlProvider>
      );
      const { rerender } = render(tree({ ...FILTERS, [key]: value }));
      expect(screen.getByLabelText(label)).toHaveValue(value);

      rerender(tree(FILTERS));

      expect(screen.getByLabelText(label)).toHaveValue("");
    },
  );
});

const EMPTY_RESULT: PaginatedResult<AuditLogRow> = {
  items: [],
  totalItems: 0,
  totalPages: 1,
  currentPage: 1,
  pageSize: 25,
};

function filterTree(filters: AuditLogFilters) {
  return (
    <TestIntlProvider locale="pl" messages={messages}>
      <AuditLogView
        result={EMPTY_RESULT}
        filters={filters}
        selectedActor={null}
      />
    </TestIntlProvider>
  );
}

function pushedUrl(): URL {
  expect(stableRouter.push).toHaveBeenCalledTimes(1);
  return new URL(String(stableRouter.push.mock.calls[0][0]), "http://test");
}

describe("AuditLogView: czyszczenie filtrów", () => {
  it("Wyczyść filtry przy aktywnym filtrze przechodzi raz pod adres bez parametrów", async () => {
    const user = userEvent.setup();
    currentSearch.value = "entityType=delivery&page=2";
    render(filterTree({ ...FILTERS, page: 2, entityType: "delivery" }));

    await user.click(screen.getByRole("button", { name: "Wyczyść filtry" }));

    expect(stableRouter.push).toHaveBeenCalledTimes(1);
    expect(stableRouter.push).toHaveBeenCalledWith("/audit-log");
  });
});

describe.each([
  ["entityType", "Typ obiektu"],
  ["entityId", "Identyfikator obiektu"],
] as const)("AuditLogView: pole filtra %s", (key, label) => {
  it("blur bez zmiany wartości nie zmienia adresu", async () => {
    const user = userEvent.setup();
    render(filterTree({ ...FILTERS, [key]: "delivery" }));

    await user.click(screen.getByLabelText(label));
    await user.tab();

    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("blur pustego pola przy braku filtra nie zmienia adresu", async () => {
    const user = userEvent.setup();
    render(filterTree(FILTERS));

    await user.click(screen.getByLabelText(label));
    await user.tab();

    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("blur z wartością różną od filtra tylko spacjami nie zmienia adresu", async () => {
    const user = userEvent.setup();
    render(filterTree({ ...FILTERS, [key]: "delivery" }));
    const input = screen.getByLabelText(label);

    await user.clear(input);
    await user.type(input, "  delivery  ");
    await user.tab();

    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("blur ze zmianą wartości przechodzi raz pod adres z nowym filtrem i bez strony", async () => {
    const user = userEvent.setup();
    render(filterTree({ ...FILTERS, page: 3 }));

    await user.type(screen.getByLabelText(label), "delivery");
    await user.tab();

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(url.searchParams.get(key)).toBe("delivery");
    expect(url.searchParams.has("page")).toBe(false);
  });

  it("takes at most 200 characters, so the address never has a text that the server ignores", async () => {
    const user = userEvent.setup({ delay: null });
    render(filterTree(FILTERS));
    const input = screen.getByLabelText(label);

    expect(input).toHaveAttribute("maxlength", "200");
    await user.type(input, `${"d".repeat(200)}x`);
    await user.tab();

    expect(pushedUrl().searchParams.get(key)).toBe("d".repeat(200));
  });

  it("nowe filtry po blur nie nadpisują tekstu wpisywanego ponownie w pole z fokusem", async () => {
    const user = userEvent.setup();
    const { rerender } = render(filterTree(FILTERS));
    const input = screen.getByLabelText(label);

    await user.type(input, "delivery");
    await user.tab();
    await user.click(input);
    await user.type(input, "-2");

    rerender(filterTree({ ...FILTERS, [key]: "delivery" }));

    const after = screen.getByLabelText(label);
    expect(after).toBe(input);
    expect(after).toHaveValue("delivery-2");
    expect(after).toHaveFocus();
  });

  it("po blur i wyczyszczeniu filtrów pole bez fokusu pokazuje pustą wartość", async () => {
    const user = userEvent.setup();
    const { rerender } = render(filterTree(FILTERS));
    const input = screen.getByLabelText(label);

    await user.type(input, "delivery");
    await user.tab();
    rerender(filterTree({ ...FILTERS, [key]: "delivery" }));
    rerender(filterTree(FILTERS));

    expect(screen.getByLabelText(label)).toHaveValue("");
    expect(screen.getByLabelText(label)).not.toHaveFocus();
  });

  it("pole bez fokusu przyjmuje nową wartość z filtrów", () => {
    const { rerender } = render(filterTree({ ...FILTERS, [key]: "a" }));

    rerender(filterTree({ ...FILTERS, [key]: "b" }));

    expect(screen.getByLabelText(label)).toHaveValue("b");
  });
});

describe("AuditLogView: kolumna daty", () => {
  const CREATED_AT_ISO = "2026-10-29T10:00:00.000Z";
  const FORMATTED_IN_WARSAW = "29.10.2026, 11:00:00";

  beforeAll(() => {
    vi.stubEnv("TZ", "Europe/Warsaw");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  function oneRowTree() {
    return (
      <TestIntlProvider locale="pl" messages={messages}>
        <TimezoneProvider timezone="Europe/Warsaw">
          <AuditLogView
            result={{
              items: [makeRow({ createdAt: new Date(CREATED_AT_ISO) })],
              totalItems: 1,
              totalPages: 1,
              currentPage: 1,
              pageSize: 25,
            }}
            filters={FILTERS}
            selectedActor={null}
          />
        </TimezoneProvider>
      </TestIntlProvider>
    );
  }

  it("HTML z serwera zawiera element time z datetime w ISO", () => {
    const html = renderToString(oneRowTree());
    const doc = new DOMParser().parseFromString(html, "text/html");

    const times = Array.from(doc.querySelectorAll("time"));
    expect(times.map((time) => time.getAttribute("datetime"))).toEqual([
      CREATED_AT_ISO,
    ]);
  });

  it("HTML z serwera nie zawiera czasu sformatowanego w strefie serwera", () => {
    const html = renderToString(oneRowTree());
    const text = new DOMParser().parseFromString(html, "text/html").body
      .textContent;

    expect(text).not.toContain(FORMATTED_IN_WARSAW);
    expect(text).not.toContain("29.10.2026");
    expect(text).not.toContain("11:00");
  });

  it("po zamontowaniu w przeglądarce pokazuje czas w strefie organizacji w elemencie time", () => {
    render(oneRowTree());

    const formatted = screen.getByText(FORMATTED_IN_WARSAW);
    const time = formatted.closest("time");
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute("datetime", CREATED_AT_ISO);
  });
});

describe("AuditLogView: pola dat od i do", () => {
  beforeAll(() => {
    vi.stubEnv("TZ", "America/Los_Angeles");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("pokazują dzień z adresu, nie dzień przeliczony przez UTC", () => {
    currentSearch.value = "from=2026-10-29&to=2026-10-30";

    render(
      filterTree({
        ...FILTERS,
        from: "2026-10-29",
        to: "2026-10-30",
      }),
    );

    expect(screen.getByLabelText("Od")).toHaveValue("29.10.2026");
    expect(screen.getByLabelText("Do")).toHaveValue("30.10.2026");
  });

  it("są puste, gdy schemat odrzucił datę z adresu", () => {
    currentSearch.value = "from=2026-02-30&to=2026-02-30";

    render(filterTree(FILTERS));

    expect(screen.getByLabelText("Od")).toHaveValue("");
    expect(screen.getByLabelText("Do")).toHaveValue("");
  });
});

describe("AuditLogView: the range of days", () => {
  const WRONG_ORDER = "Pierwszy dzień jest po ostatnim";
  const WRONG_DATE = /^Wpisz datę, na przykład 31\.12\.\d{4}$/;

  function expectEmptyRangeWithoutError() {
    expect(screen.getByLabelText("Od")).toHaveValue("");
    expect(screen.getByLabelText("Do")).toHaveValue("");
    expect(screen.getByLabelText("Od")).not.toBeInvalid();
    expect(screen.getByLabelText("Do")).not.toBeInvalid();
    expect(screen.queryByText(WRONG_DATE)).toBeNull();
    expect(screen.queryByText(WRONG_ORDER)).toBeNull();
  }

  it("is a group with the name of the date column", () => {
    render(filterTree(FILTERS));

    const group = screen.getByRole("group", { name: "Data" });
    expect(group).toContainElement(screen.getByLabelText("Od"));
    expect(group).toContainElement(screen.getByLabelText("Do"));
    expect(screen.getByLabelText("Od")).toHaveAttribute("id", "audit-log-from");
    expect(screen.getByLabelText("Do")).toHaveAttribute("id", "audit-log-to");
  });

  it("a first day goes once to the first page and keeps the other filters", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=3&action=member.invited";
    render(filterTree({ ...FILTERS, page: 3, action: "member.invited" }));

    await user.type(screen.getByLabelText("Od"), "17.12.2026");
    expect(stableRouter.push).not.toHaveBeenCalled();
    await user.tab();

    const url = pushedUrl();
    expect(url.pathname).toBe("/audit-log");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "member.invited",
      from: "2026-12-17",
    });
  });

  it("another first day replaces the old one in the address", async () => {
    const user = userEvent.setup();
    currentSearch.value = "from=2026-12-01";
    render(filterTree({ ...FILTERS, from: "2026-12-01" }));

    await user.clear(screen.getByLabelText("Od"));
    await user.type(screen.getByLabelText("Od"), "17.12.2026");
    await user.tab();

    expect(stableRouter.push.mock.calls).toEqual([
      ["/audit-log?from=2026-12-17"],
    ]);
  });

  it("a page that comes late keeps the given first day and the last day being typed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(filterTree(FILTERS));
    await user.type(screen.getByLabelText("Od"), "17.12.2026");
    await user.tab();
    expect(screen.getByLabelText("Od")).toHaveValue("17.12.2026");
    await user.type(screen.getByLabelText("Do"), "20.1");

    rerender(filterTree({ ...FILTERS, from: "2026-12-17" }));
    expect(screen.getByLabelText("Do")).toHaveValue("20.1");
    expect(screen.getByLabelText("Do")).toHaveFocus();

    rerender(
      filterTree({ ...FILTERS, from: "2026-12-17", action: "member.invited" }),
    );
    expect(screen.getByLabelText("Od")).toHaveValue("17.12.2026");
    expect(screen.getByLabelText("Do")).toHaveValue("20.1");
    expect(screen.getByLabelText("Do")).toHaveFocus();
  });

  it("two corrected ends go to the address at once", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=3&to=2026-12-10";
    render(filterTree({ ...FILTERS, page: 3, to: "2026-12-10" }));

    await user.type(screen.getByLabelText("Od"), "11.12.2026");
    await user.tab();
    expect(screen.getByText(WRONG_ORDER)).toBeVisible();
    expect(stableRouter.push).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Do"));
    await user.type(screen.getByLabelText("Do"), "20.12.2026");
    await user.tab();

    expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
      from: "2026-12-11",
      to: "2026-12-20",
    });
  });

  it.each([
    ["Od", "from"],
    ["Do", "to"],
  ])(
    "deleting the only day, %s, leaves no day in the address",
    async (label, key) => {
      const user = userEvent.setup();
      currentSearch.value = `${key}=2026-12-17&page=2`;
      render(filterTree({ ...FILTERS, page: 2, [key]: "2026-12-17" }));

      await user.clear(screen.getByLabelText(label));
      await user.tab();

      expect(stableRouter.push.mock.calls).toEqual([["/audit-log"]]);
    },
  );

  it("clearing the filters also empties a wrong date, every time", async () => {
    const user = userEvent.setup();
    const filtered = {
      ...FILTERS,
      action: "member.invited",
      from: "2026-12-01",
    };
    currentSearch.value = "action=member.invited&from=2026-12-01";
    const { rerender } = render(filterTree(filtered));
    await user.type(screen.getByLabelText("Do"), "4.3.26");
    await user.tab();
    expect(screen.getByText(WRONG_DATE)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
    expect(stableRouter.push.mock.calls).toEqual([["/audit-log"]]);
    rerender(filterTree(FILTERS));
    expectEmptyRangeWithoutError();

    rerender(filterTree({ ...FILTERS, action: "member.invited" }));
    await user.type(screen.getByLabelText("Od"), "4.3.26");
    await user.tab();
    expect(screen.getByText(WRONG_DATE)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
    rerender(filterTree(FILTERS));
    expectEmptyRangeWithoutError();
  });

  it("clearing the filters right after a typed day empties it before the page has it", async () => {
    const user = userEvent.setup();
    currentSearch.value = "action=member.invited";
    const { rerender } = render(
      filterTree({ ...FILTERS, action: "member.invited" }),
    );

    await user.type(screen.getByLabelText("Od"), "17.12.2026");
    await user.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
    rerender(filterTree(FILTERS));

    expect(stableRouter.push.mock.lastCall).toEqual(["/audit-log"]);
    expectEmptyRangeWithoutError();
  });
});

describe("AuditLogView column choice", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("has one Columns button, in the filter card and not in the card of the table", () => {
    renderView([makeRow()]);

    const columns = screen.getByRole("button", { name: "Kolumny" });
    const filters = screen
      .getByLabelText("Akcja")
      .closest('[data-slot="card"]');
    expect(filters).toContainElement(columns);
    expect(screen.getByLabelText("Akcja")).toAppearBefore(columns);
    expect(filters).not.toContainElement(screen.getByRole("table"));
    expect(
      screen.getByRole("table").closest('[data-slot="card"]'),
    ).toBeInTheDocument();
  });

  it("hides a column and stores the choice under audit-log", async () => {
    const user = userEvent.setup();
    renderView([makeRow()]);
    expect(
      screen.getByRole("columnheader", { name: "Obiekt" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Kolumny" }));
    await user.click(await screen.findByRole("switch", { name: "Obiekt" }));

    expect(
      screen.queryByRole("columnheader", { name: "Obiekt" }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem("data-table:columns:audit-log")).toBe(
      '{"entityType":false}',
    );
  });

  it("starts with the stored choice", () => {
    window.localStorage.setItem(
      "data-table:columns:audit-log",
      '{"entityType":false}',
    );

    renderView([makeRow()]);

    expect(
      screen.queryByRole("columnheader", { name: "Obiekt" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Autor" }),
    ).toBeInTheDocument();
  });

  it("has no Columns button without results", () => {
    renderView([]);

    expect(
      screen.queryByRole("button", { name: "Kolumny" }),
    ).not.toBeInTheDocument();
  });
});

describe("AuditLogView: waiting for the next page", () => {
  type Result = PaginatedResult<AuditLogRow>;
  const actions: [
    string,
    (user: ReturnType<typeof userEvent.setup>) => Promise<void>,
  ][] = [
    [
      "a new order",
      (user) => user.click(screen.getByRole("button", { name: "Akcja" })),
    ],
    [
      "cleared filters",
      (user) =>
        user.click(screen.getByRole("button", { name: "Wyczyść filtry" })),
    ],
    [
      "the next page",
      (user) => user.click(screen.getByRole("button", { name: "Następna" })),
    ],
  ];

  const OLD: Result = {
    items: [makeRow({ action: "old.action" })],
    totalItems: 60,
    totalPages: 3,
    currentPage: 1,
    pageSize: 25,
  };
  const NEW: Result = { ...OLD, items: [makeRow({ action: "new.action" })] };

  function tree(result: Result) {
    return (
      <TestIntlProvider locale="pl" messages={messages}>
        <AuditLogView
          result={result}
          filters={{ ...FILTERS, entityType: "delivery" }}
          selectedActor={null}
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

      expect(screen.getByText("old.action")).toBeInTheDocument();
      expect(isBusy(screen.getByRole("table"))).toBe(true);
      expect(isDimmed(screen.getByRole("table"))).toBe(true);

      await arrive(NEW);

      expect(screen.getByText("new.action")).toBeInTheDocument();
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
    expect(isBusy(screen.getByText("Brak wpisów"))).toBe(false);
    expect(isDimmed(screen.getByText("Brak wpisów"))).toBe(false);

    await act(() =>
      user.click(screen.getByRole("button", { name: "Wyczyść filtry" })),
    );

    expect(isBusy(screen.getByText("Brak wpisów"))).toBe(true);
    expect(isDimmed(screen.getByText("Brak wpisów"))).toBe(true);

    await arrive(NEW);

    expect(isBusy(screen.getByRole("table"))).toBe(false);
  });
});
