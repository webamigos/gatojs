import { startTransition, useState, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreMessagesEn from "@/app/messages/en.json";
import coreMessagesPl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import apiKeysEn from "../../i18n/en.json";
import apiKeysPl from "../../i18n/pl.json";

const { address, navigate, toastError } = vi.hoisted(() => ({
  address: { search: "" },
  navigate: vi.fn<(href: string) => void>(),
  toastError: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: navigate, replace: navigate, refresh: vi.fn() }),
  usePathname: () => "/api-keys/0190a000-0000-7000-8000-0000000000c1",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(address.search),
  useParams: () => ({
    locale: "en",
    id: "0190a000-0000-7000-8000-0000000000c1",
  }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: toastError },
}));

import type { LogPage } from "@/shared/components/log-pages/merge-log-pages";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import type { ApiKeyCallRow } from "../../contracts/call-log.types";
import { ApiKeyActivity } from "../api-key-activity";

type Page = LogPage<ApiKeyCallRow>;
type ActivityProps = ComponentProps<typeof ApiKeyActivity>;

const MESSAGES = {
  en: { ...coreMessagesEn, "api-keys": apiKeysEn },
  pl: { ...coreMessagesPl, "api-keys": apiKeysPl },
};

const loadOlder = vi.fn<(cursor: string) => Promise<Page>>();

function call(overrides: Partial<ApiKeyCallRow> = {}): ApiKeyCallRow {
  return {
    id: "call-1",
    createdAt: new Date("2027-02-15T11:00:00.000Z"),
    operation: "organization.read",
    method: "GET",
    status: 200,
    outcome: "ok",
    reason: null,
    durationMs: 12,
    count: 1,
    ...overrides,
  };
}

const FIRST = call({ id: "call-3", operation: "first.read" });
const SECOND = call({ id: "call-2", operation: "second.read" });
const THIRD = call({ id: "call-1", operation: "third.read" });

function page(items: ApiKeyCallRow[], nextCursor: string | null = null): Page {
  return { items, nextCursor };
}

function activity(
  props: Partial<ActivityProps> = {},
  { locale = "en", serviceMode = false }: RenderOptions = {},
) {
  return (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <TimezoneProvider timezone="Europe/Warsaw">
        <ServiceModeProvider
          active={serviceMode}
          organizationId="org-7"
          organizationName="Acme"
        >
          <ApiKeyActivity
            name="CRM"
            calls={page([call()])}
            outcome={null}
            limit={300}
            retentionDays={30}
            loadOlder={loadOlder}
            {...props}
          />
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>
  );
}

interface RenderOptions {
  locale?: "en" | "pl";
  serviceMode?: boolean;
}

function renderActivity(
  props: Partial<ActivityProps> = {},
  options?: RenderOptions,
) {
  return render(activity(props, options));
}

function cellsOfFirstCall(): string[] {
  return within(screen.getAllByRole("row")[1])
    .getAllByRole("cell")
    .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " "));
}

function shownOperations(): string[] {
  return screen
    .queryAllByText(/^(first|second|third)\.read$/)
    .map((cell) => cell.textContent ?? "");
}

const olderButton = () => screen.getByRole("button", { name: "Load older" });

function destination(): string {
  expect(navigate).toHaveBeenCalledTimes(1);
  const { pathname, search } = new URL(
    navigate.mock.calls[0][0],
    "http://localhost/api-keys/0190a000-0000-7000-8000-0000000000c1",
  );
  return `${pathname}${search}`;
}

beforeEach(() => {
  address.search = "";
  navigate.mockReset();
  toastError.mockReset();
  loadOlder.mockReset();
});

describe("a call in the activity of a key", () => {
  it("shows its values in the timezone of the organization", () => {
    renderActivity();

    expect(cellsOfFirstCall()).toEqual([
      "2/15/27, 12:00 PM",
      "organization.read",
      "GET",
      "OK",
      "200",
      "12 ms",
    ]);
  });

  it("shows a dash for a missing method, status and duration", () => {
    renderActivity({
      calls: page([call({ method: null, status: null, durationMs: null })]),
    });

    expect(cellsOfFirstCall()).toEqual([
      "2/15/27, 12:00 PM",
      "organization.read",
      "-",
      "OK",
      "-",
      "-",
    ]);
  });

  it("shows a duration of zero as 0 ms", () => {
    renderActivity({ calls: page([call({ durationMs: 0 })]) });

    expect(cellsOfFirstCall()[5]).toBe("0 ms");
  });

  it.each([
    ["ok", "OK"],
    ["failed", "Failed"],
    ["denied", "Denied"],
    ["invalid_input", "Invalid input"],
    ["mutation_denied", "Change denied"],
    ["rate_limited", "Over the limit"],
    ["error", "Error"],
  ] as const)("names the outcome %s: %s", (outcome, label) => {
    renderActivity({ calls: page([call({ outcome })]) });

    expect(cellsOfFirstCall()[3]).toBe(label);
  });

  it.each([
    ["revoked", "Denied (revoked key)"],
    ["expired", "Denied (expired key)"],
    ["scope", "Denied (missing scope)"],
  ] as const)("names the reason %s: %s", (reason, label) => {
    renderActivity({ calls: page([call({ outcome: "denied", reason })]) });

    expect(cellsOfFirstCall()[3]).toBe(label);
  });

  it("shows how many refusals a merged row stands for", () => {
    renderActivity({
      calls: page([call({ outcome: "rate_limited", count: 40 })]),
    });

    expect(cellsOfFirstCall()[3]).toBe("Over the limit × 40");
  });

  it("shows the reason and the number of a merged row", () => {
    renderActivity({
      calls: page([call({ outcome: "denied", reason: "expired", count: 2 })]),
    });

    expect(cellsOfFirstCall()[3]).toBe("Denied (expired key) × 2");
  });

  it("is written in Polish", () => {
    renderActivity(
      { calls: page([call({ outcome: "denied", reason: "revoked" })]) },
      { locale: "pl" },
    );

    expect(cellsOfFirstCall()).toEqual([
      "15.02.2027, 12:00",
      "organization.read",
      "GET",
      "Odmowa (klucz unieważniony)",
      "200",
      "12 ms",
    ]);
  });
});

describe("the heading of the activity page", () => {
  it("names the key, its limit and the retention period", () => {
    renderActivity();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^Activity: CRM$/,
    );
    expect(
      screen.getByText(
        "Limit: 300 calls per minute. Entries are kept for 30 days.",
      ),
    ).toBeVisible();
  });

  it("names a deleted key", () => {
    renderActivity({ name: null });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^Activity: Deleted key$/,
    );
  });

  it("is written in Polish", () => {
    renderActivity({ name: null }, { locale: "pl" });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^Aktywność: Usunięty klucz$/,
    );
    expect(
      screen.getByText(
        "Limit wywołań na minutę: 300. Wpisy przechowujemy przez 30 dni.",
      ),
    ).toBeVisible();
  });

  it.each([
    ["en", "Limit: 5 calls per minute. Entries are kept for 1 day."],
    ["pl", "Limit wywołań na minutę: 5. Wpisy przechowujemy przez 1 dzień."],
  ] as const)("says one day in the singular in %s", (locale, text) => {
    renderActivity({ limit: 5, retentionDays: 1 }, { locale });

    expect(screen.getByText(text)).toBeVisible();
  });

  it("links back to the list of keys", () => {
    renderActivity();

    expect(
      screen.getByRole("link", { name: "Back to API keys" }),
    ).toHaveAttribute("href", "/api-keys");
  });
});

describe("the table of calls", () => {
  it("has named columns and no sorting of the loaded part", () => {
    renderActivity();

    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "Time",
      "Operation",
      "Method",
      "Outcome",
      "HTTP status",
      "Duration",
    ]);
    for (const header of headers) {
      expect(within(header).queryByRole("button")).not.toBeInTheDocument();
    }
  });

  it("is alone in a card, with the Columns button outside it", () => {
    renderActivity();

    const card = screen.getByRole("table").closest('[data-slot="card"]');
    expect(card).toBeInTheDocument();
    expect(card).not.toContainElement(
      screen.getByRole("button", { name: "Columns" }),
    );
    expect(card).not.toContainElement(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    );
  });

  it("is absent without calls, together with Load older", () => {
    renderActivity({ calls: page([]) });

    expect(screen.getByText("No calls in this period.")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["en", null, "No calls in this period."],
    ["pl", null, "Brak wywołań w tym okresie."],
    ["en", "denied", "No calls with this outcome."],
    ["pl", "denied", "Brak wywołań z tym wynikiem."],
    ["en", "ok", "No calls with this outcome."],
  ] as const)(
    "without calls says why, in %s for the outcome %s",
    (locale, outcome, text) => {
      renderActivity({ outcome, calls: page([]) }, { locale });

      expect(screen.getAllByText(/^(No calls|Brak wywołań)/)).toHaveLength(1);
      expect(screen.getByText(text)).toBeVisible();
    },
  );

  it.each([
    ["en", "Calls"],
    ["pl", "Wywołania"],
  ] as const)("has a name in %s: %s", (locale, name) => {
    renderActivity({}, { locale });

    expect(screen.getByRole("table", { name })).toBeVisible();
  });

  it("offers every column by its name in the Columns panel", async () => {
    const user = userEvent.setup();
    renderActivity();

    await user.click(screen.getByRole("button", { name: "Columns" }));

    const switches = await screen.findAllByRole("switch");
    expect(switches.map((option) => option.getAttribute("aria-label"))).toEqual(
      ["Time", "Operation", "Method", "Outcome", "HTTP status", "Duration"],
    );
  });
});

describe("the filter by outcome", () => {
  it("offers every outcome except the denied change, which no call with a key gets", async () => {
    const user = userEvent.setup();
    renderActivity();

    await user.click(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    );

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "All outcomes",
      "OK",
      "Failed",
      "Denied",
      "Invalid input",
      "Over the limit",
      "Error",
    ]);
  });

  it("names a denied change that comes from the address", () => {
    address.search = "outcome=mutation_denied";
    renderActivity({ outcome: "mutation_denied", calls: page([]) });

    expect(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    ).toHaveTextContent("Change denied");
    expect(screen.getByText("No calls with this outcome.")).toBeVisible();
  });

  it("goes from a denied change in the address back to all outcomes", async () => {
    address.search = "outcome=mutation_denied";
    const user = userEvent.setup();
    renderActivity({ outcome: "mutation_denied" });

    await user.click(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "All outcomes" }),
    );

    expect(destination()).toBe(
      "/api-keys/0190a000-0000-7000-8000-0000000000c1",
    );
  });

  it("writes the chosen outcome to the address", async () => {
    const user = userEvent.setup();
    renderActivity();

    await user.click(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "Over the limit" }),
    );

    expect(destination()).toBe(
      "/api-keys/0190a000-0000-7000-8000-0000000000c1?outcome=rate_limited",
    );
  });

  it("removes the outcome from the address for all outcomes", async () => {
    address.search = "outcome=denied";
    const user = userEvent.setup();
    renderActivity({ outcome: "denied" });

    await user.click(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "All outcomes" }),
    );

    expect(destination()).toBe(
      "/api-keys/0190a000-0000-7000-8000-0000000000c1",
    );
  });

  it("shows the current choice, also when it finds no calls", () => {
    address.search = "outcome=denied";
    renderActivity({ outcome: "denied", calls: page([]) });

    expect(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    ).toHaveTextContent("Denied");
    expect(screen.getByText("No calls with this outcome.")).toBeVisible();
  });

  it.each([
    [null, "All outcomes"],
    ["denied", "Denied"],
  ] as const)(
    "marks the current choice %s in its list",
    async (outcome, name) => {
      const user = userEvent.setup();
      renderActivity({ outcome });

      await user.click(
        screen.getByRole("combobox", { name: "Filter by outcome" }),
      );
      await screen.findAllByRole("option");

      expect(
        screen
          .getAllByRole("option", { selected: true })
          .map((option) => option.textContent),
      ).toEqual([name]);
    },
  );

  it("shows all outcomes without a choice", () => {
    renderActivity();

    expect(
      screen.getByRole("combobox", { name: "Filter by outcome" }),
    ).toHaveTextContent("All outcomes");
  });
});

describe("the list while a new filter loads", () => {
  type View = Partial<ActivityProps>;

  const DENIED = call({
    id: "call-9",
    operation: "second.read",
    outcome: "denied",
  });
  const FAILED = call({
    id: "call-8",
    operation: "third.read",
    outcome: "failed",
  });

  // WHY: as the Next.js router does, a navigation is a transition that waits for the server.
  function NavigatedActivity({
    first,
    answers,
  }: {
    first: View;
    answers: Record<string, Promise<View>>;
  }) {
    const [view, setView] = useState(first);
    navigate.mockImplementation((href) => {
      const outcome = new URL(href, "http://localhost").searchParams.get(
        "outcome",
      );
      startTransition(async () => {
        const answer = await answers[outcome ?? "none"];
        startTransition(() => setView(answer));
      });
    });
    return activity(view);
  }

  const filter = () =>
    screen.getByRole("combobox", { name: "Filter by outcome" });

  async function choose(name: string) {
    const user = userEvent.setup();
    await user.click(filter());
    await user.click(await screen.findByRole("option", { name }));
    await waitFor(() =>
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
    );
  }

  function busyParts(): Element[] {
    return [...document.querySelectorAll('[aria-busy="true"]')];
  }

  it("is busy, with its old calls and a usable filter, until the answer", async () => {
    const denied = Promise.withResolvers<View>();
    render(
      <NavigatedActivity
        first={{ calls: page([FIRST]) }}
        answers={{ denied: denied.promise }}
      />,
    );
    expect(busyParts()).toEqual([]);

    await choose("Denied");

    expect(busyParts()).toHaveLength(1);
    const [list] = busyParts();
    expect(screen.getByRole("table").closest('[aria-busy="true"]')).toBe(list);
    expect(shownOperations()).toEqual(["first.read"]);
    expect(list).not.toContainElement(filter());
    expect(filter()).toBeEnabled();
    expect(filter()).not.toHaveAttribute("aria-disabled", "true");

    denied.resolve({ outcome: "denied", calls: page([DENIED]) });

    await waitFor(() => expect(shownOperations()).toEqual(["second.read"]));
    expect(busyParts()).toEqual([]);
  });

  it("is busy also when it is empty", async () => {
    const all = Promise.withResolvers<View>();
    render(
      <NavigatedActivity
        first={{ outcome: "error", calls: page([]) }}
        answers={{ none: all.promise }}
      />,
    );

    await choose("All outcomes");

    expect(
      screen
        .getByText("No calls with this outcome.")
        .closest('[aria-busy="true"]'),
    ).toBeInTheDocument();

    all.resolve({ calls: page([FIRST]) });

    await waitFor(() => expect(shownOperations()).toEqual(["first.read"]));
    expect(busyParts()).toEqual([]);
  });

  it("stays busy until the answer to the last choice", async () => {
    const denied = Promise.withResolvers<View>();
    const failed = Promise.withResolvers<View>();
    render(
      <NavigatedActivity
        first={{ calls: page([FIRST]) }}
        answers={{ denied: denied.promise, failed: failed.promise }}
      />,
    );

    await choose("Denied");
    await choose("Failed");

    expect(navigate.mock.calls).toEqual([
      ["/api-keys/0190a000-0000-7000-8000-0000000000c1?outcome=denied"],
      ["/api-keys/0190a000-0000-7000-8000-0000000000c1?outcome=failed"],
    ]);
    await act(async () =>
      denied.resolve({ outcome: "denied", calls: page([DENIED]) }),
    );
    expect(busyParts()).toHaveLength(1);

    failed.resolve({ outcome: "failed", calls: page([FAILED]) });
    await waitFor(() => expect(shownOperations()).toEqual(["third.read"]));
    expect(busyParts()).toEqual([]);
  });
});

describe("the focus when older calls arrive", () => {
  const NEWEST = call({
    id: "call-4",
    operation: "newest.read",
    createdAt: new Date("2027-02-15T11:00:00.000Z"),
  });
  const LATEST = call({
    ...FIRST,
    createdAt: new Date("2027-02-15T10:00:00.000Z"),
  });
  const OLDER = call({
    ...SECOND,
    createdAt: new Date("2027-02-15T09:00:00.000Z"),
  });
  const OLDEST = call({
    ...THIRD,
    createdAt: new Date("2027-02-15T08:00:00.000Z"),
  });

  async function loadWithKeyboard(user: ReturnType<typeof userEvent.setup>) {
    act(() => olderButton().focus());
    await user.keyboard("{Enter}");
  }

  function expectFocusOnTimeOf(operation: string, time: string) {
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveTextContent(time);
    expect(focused.closest("td")).toBeInTheDocument();
    expect(focused.closest("tr")).toHaveTextContent(operation);
  }

  it("moves to the time of the first new call with the last page", async () => {
    loadOlder.mockResolvedValue(page([OLDER, OLDEST]));
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST], "cursor-1") });

    await loadWithKeyboard(user);
    await screen.findByText("third.read");

    await waitFor(() =>
      expectFocusOnTimeOf("second.read", "2/15/27, 10:00 AM"),
    );
  });

  it("moves to the last call when the last page is empty", async () => {
    loadOlder.mockResolvedValue(page([]));
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST, OLDER], "cursor-1") });

    await loadWithKeyboard(user);

    await waitFor(() =>
      expectFocusOnTimeOf("second.read", "2/15/27, 10:00 AM"),
    );
  });

  it("stays on the button while there are more pages", async () => {
    loadOlder.mockResolvedValue(page([OLDER], "cursor-2"));
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST], "cursor-1") });

    await loadWithKeyboard(user);
    await screen.findByText("second.read");

    expect(olderButton()).toHaveFocus();
  });

  it("stays where it was moved before the last page arrived", async () => {
    const answer = Promise.withResolvers<Page>();
    loadOlder.mockReturnValue(answer.promise);
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST], "cursor-1") });
    const back = screen.getByRole("link", { name: "Back to API keys" });

    await loadWithKeyboard(user);
    act(() => back.focus());
    await act(async () => answer.resolve(page([OLDER])));

    expect(shownOperations()).toEqual(["first.read", "second.read"]);
    expect(back).toHaveFocus();
  });

  it("stays on its call when a refresh adds a newer one above", async () => {
    loadOlder.mockResolvedValue(page([OLDER]));
    const user = userEvent.setup();
    const { rerender } = renderActivity({ calls: page([LATEST], "cursor-1") });
    await loadWithKeyboard(user);
    await waitFor(() =>
      expectFocusOnTimeOf("second.read", "2/15/27, 10:00 AM"),
    );

    rerender(activity({ calls: page([NEWEST, LATEST], "cursor-1") }));

    expect(screen.getByText("newest.read")).toBeVisible();
    expectFocusOnTimeOf("second.read", "2/15/27, 10:00 AM");
  });

  it("does not stop on the times with Tab", async () => {
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST, OLDER], "cursor-1") });

    await user.tab();
    expect(
      screen.getByRole("link", { name: "Back to API keys" }),
    ).toHaveFocus();
    act(() => screen.getByRole("button", { name: "Columns" }).focus());
    await user.tab();

    expect(olderButton()).toHaveFocus();
  });

  it("does not stop the last page from showing without the Time column", async () => {
    loadOlder.mockResolvedValue(page([OLDER]));
    const user = userEvent.setup();
    renderActivity({ calls: page([LATEST], "cursor-1") });
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("switch", { name: "Time" }));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("switch")).not.toBeInTheDocument(),
    );

    await loadWithKeyboard(user);

    expect(await screen.findByText("second.read")).toBeVisible();
    expect(
      screen.queryByRole("columnheader", { name: "Time" }),
    ).not.toBeInTheDocument();
  });
});

describe("older calls", () => {
  it("have no button when there are none", () => {
    renderActivity({ calls: page([FIRST]) });

    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("follow the current rows page by page until the last one", async () => {
    loadOlder
      .mockResolvedValueOnce(page([SECOND], "cursor-2"))
      .mockResolvedValueOnce(page([THIRD]));
    const user = userEvent.setup();
    renderActivity({ calls: page([FIRST], "cursor-1") });

    await user.click(olderButton());
    await screen.findByText("second.read");
    await user.click(olderButton());
    await screen.findByText("third.read");

    expect(shownOperations()).toEqual([
      "first.read",
      "second.read",
      "third.read",
    ]);
    expect(loadOlder.mock.calls).toEqual([["cursor-1"], ["cursor-2"]]);
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("that cannot be read leave the rows and the button", async () => {
    loadOlder.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderActivity({ calls: page([FIRST], "cursor-1") });

    await user.click(olderButton());

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    expect(shownOperations()).toEqual(["first.read"]);
    expect(olderButton()).toBeEnabled();
  });

  it("are read in service mode without a confirmation", async () => {
    loadOlder.mockResolvedValue(page([SECOND]));
    const user = userEvent.setup();
    renderActivity({ calls: page([FIRST], "cursor-1") }, { serviceMode: true });

    await user.click(olderButton());

    expect(await screen.findByText("second.read")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("of all outcomes are dropped when an outcome is chosen", async () => {
    const denied = call({
      id: "call-9",
      operation: "first.read",
      outcome: "denied",
    });
    loadOlder.mockResolvedValue(page([SECOND], "cursor-2"));
    const user = userEvent.setup();
    const { rerender } = renderActivity({ calls: page([denied], "cursor-1") });
    await user.click(olderButton());
    await screen.findByText("second.read");

    rerender(
      activity({ outcome: "denied", calls: page([denied], "cursor-3") }),
    );

    expect(shownOperations()).toEqual(["first.read"]);
  });

  it("that arrive after an outcome was chosen are not shown", async () => {
    const denied = call({
      id: "call-9",
      operation: "first.read",
      outcome: "denied",
    });
    const answer = Promise.withResolvers<Page>();
    loadOlder.mockReturnValue(answer.promise);
    const user = userEvent.setup();
    const { rerender } = renderActivity({ calls: page([denied], "cursor-1") });
    await user.click(olderButton());

    rerender(
      activity({ outcome: "denied", calls: page([denied], "cursor-3") }),
    );
    await act(async () => answer.resolve(page([SECOND], "cursor-2")));

    expect(shownOperations()).toEqual(["first.read"]);
  });

  it("of one outcome do not keep the button busy for another", async () => {
    const denied = call({ id: "call-9", outcome: "denied" });
    const failed = call({ id: "call-8", outcome: "failed" });
    loadOlder.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    const { rerender } = renderActivity({
      outcome: "denied",
      calls: page([denied], "cursor-1"),
    });
    await user.click(olderButton());
    expect(olderButton()).toHaveAttribute("aria-disabled", "true");

    rerender(
      activity({ outcome: "failed", calls: page([failed], "cursor-3") }),
    );

    expect(olderButton()).not.toHaveAttribute("aria-disabled", "true");
  });
});
