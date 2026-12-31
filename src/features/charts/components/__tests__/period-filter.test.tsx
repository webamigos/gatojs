import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";

const { router, current } = vi.hoisted(() => ({
  router: { push: vi.fn<(href: string) => void>() },
  current: { params: new URLSearchParams() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => router }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));

import { PeriodFilter } from "../period-filter";
import { chartsMessages, type ChartsLocale } from "./charts-messages";

type Chosen = ComponentProps<typeof PeriodFilter>["chosen"];
type User = ReturnType<typeof userEvent.setup>;

const LAST_30_DAYS: Chosen = {
  choice: "30d",
  from: "2026-12-02",
  to: "2026-12-31",
};
const OWN_RANGE: Chosen = {
  choice: "custom",
  from: "2026-01-05",
  to: "2026-01-20",
};

function filter(
  chosen: Chosen,
  locale: ChartsLocale = "en",
  children?: ReactNode,
) {
  return (
    <TestIntlProvider locale={locale} messages={chartsMessages[locale]}>
      <PeriodFilter pathname="/costs" chosen={chosen}>
        {children}
      </PeriodFilter>
    </TestIntlProvider>
  );
}

function openPage(query: string, chosen: Chosen, locale?: ChartsLocale) {
  current.params = new URLSearchParams(query);
  const { rerender } = render(filter(chosen, locale));
  return { user: userEvent.setup(), rerender };
}

const OTHER_FILTERS = (
  <>
    <button type="button">Branch</button>
    <button type="button">Model</button>
  </>
);

function openPageWithOtherFilters(chosen: Chosen) {
  render(filter(chosen, "en", OTHER_FILTERS));
  return userEvent.setup();
}

function controlsOfTheRow() {
  const row = screen.getByRole("button", { name: "Branch" }).parentElement;
  const controls = [
    ["Period", screen.getByRole("combobox", { name: "Period" })],
    ["From", screen.queryByRole("textbox", { name: "From" })],
    ["To", screen.queryByRole("textbox", { name: "To" })],
    ["Branch", screen.getByRole("button", { name: "Branch" })],
    ["Model", screen.getByRole("button", { name: "Model" })],
  ] as const;
  return Array.from(row?.children ?? [])
    .map((item) =>
      controls
        .filter(([, control]) => item.contains(control) && control !== null)
        .map(([name]) => name),
    )
    .filter((names) => names.length > 0);
}

function expectOtherFiltersAfterTheDays() {
  const items = controlsOfTheRow();
  expect(items[0]).toEqual(["Period"]);
  expect(items.flat()).toEqual(["Period", "From", "To", "Branch", "Model"]);
  expect(items.slice(-2)).toEqual([["Branch"], ["Model"]]);
}

async function choose(user: User, name: string) {
  await user.click(screen.getByRole("combobox", { name: "Period" }));
  await user.click(await screen.findByRole("option", { name }));
}

async function enter(user: User, name: "From" | "To", text: string) {
  const field = screen.getByRole("textbox", { name });
  await user.clear(field);
  if (text !== "") {
    await user.type(field, text);
  }
  await user.tab();
}

function openedAddresses() {
  return router.push.mock.calls.map(([href]) => {
    const url = new URL(href, "https://app.test");
    return [url.pathname, Object.fromEntries(url.searchParams)];
  });
}

beforeEach(() => {
  current.params = new URLSearchParams();
});

describe("PeriodFilter", () => {
  it.each([
    [
      "en",
      "Period",
      "Last 30 days",
      [
        "Last 7 days",
        "Last 30 days",
        "Last 90 days",
        "This month",
        "This year",
        "Own range",
      ],
    ],
    [
      "pl",
      "Okres",
      "Ostatnie 30 dni",
      [
        "Ostatnie 7 dni",
        "Ostatnie 30 dni",
        "Ostatnie 90 dni",
        "Ten miesiąc",
        "Ten rok",
        "Własny zakres",
      ],
    ],
  ] as const)(
    "names the chosen period and the six choices in %s",
    async (locale, label, chosen, choices) => {
      const { user } = openPage("", LAST_30_DAYS, locale);
      const select = screen.getByRole("combobox", { name: label });
      expect(select).toHaveTextContent(chosen);
      expect(screen.queryByRole("textbox")).toBeNull();

      await user.click(select);

      expect(
        (await screen.findAllByRole("option")).map(
          ({ textContent }) => textContent,
        ),
      ).toEqual(choices);
    },
  );

  it.each([
    ["Last 7 days", "7d"],
    ["Last 30 days", "30d"],
    ["Last 90 days", "90d"],
    ["This month", "month"],
    ["This year", "year"],
  ])(
    "puts %s in the address without the days and the page",
    async (name, period) => {
      const { user } = openPage(
        "period=custom&from=2026-01-05&to=2026-01-20&page=3&model=small",
        OWN_RANGE,
      );

      await choose(user, name);

      expect(openedAddresses()).toEqual([
        ["/costs", { period, model: "small" }],
      ]);
    },
  );

  it("shows the days of an own range from the address", () => {
    openPage("period=custom&from=2026-01-05&to=2026-01-20", OWN_RANGE);

    expect(screen.getByRole("combobox", { name: "Period" })).toHaveTextContent(
      "Own range",
    );
    expect(screen.getByRole("textbox", { name: "From" })).toHaveValue(
      "01/05/2026",
    );
    expect(screen.getByRole("textbox", { name: "To" })).toHaveValue(
      "01/20/2026",
    );
  });

  it("starts an own range from the chosen period and writes it after a change", async () => {
    const { user } = openPage("period=30d&page=3&model=small", LAST_30_DAYS);

    await choose(user, "Own range");

    expect(screen.getByRole("textbox", { name: "From" })).toHaveValue(
      "12/02/2026",
    );
    expect(screen.getByRole("textbox", { name: "To" })).toHaveValue(
      "12/31/2026",
    );
    expect(openedAddresses()).toEqual([]);

    await enter(user, "From", "12/10/2026");

    expect(openedAddresses()).toEqual([
      [
        "/costs",
        {
          period: "custom",
          from: "2026-12-10",
          to: "2026-12-31",
          model: "small",
        },
      ],
    ]);
  });

  it.each([
    ["an empty day", ""],
    ["a day that does not exist", "02/30/2026"],
    ["the start after the end", "01/21/2026"],
  ])("does not write an own range with %s", async (_, from) => {
    const { user } = openPage(
      "period=custom&from=2026-01-05&to=2026-01-20",
      OWN_RANGE,
    );

    await enter(user, "From", from);

    expect(openedAddresses()).toEqual([]);
  });

  it("says that an own range is too long and does not write it", async () => {
    const { user } = openPage(
      "period=custom&from=2026-01-05&to=2026-01-20",
      OWN_RANGE,
    );

    await enter(user, "From", "01/15/2023");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose at most 1100 days",
    );
    expect(openedAddresses()).toEqual([]);

    await enter(user, "From", "01/17/2023");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(openedAddresses()).toEqual([
      ["/costs", { period: "custom", from: "2023-01-17", to: "2026-01-20" }],
    ]);
  });

  it("does not say that a new range from the page is too long", async () => {
    const { user, rerender } = openPage(
      "period=custom&from=2026-01-05&to=2026-01-20",
      OWN_RANGE,
    );
    await enter(user, "From", "01/15/2023");
    expect(screen.getByRole("alert")).toBeVisible();

    rerender(
      filter({ choice: "custom", from: "2026-02-01", to: "2026-02-10" }),
    );

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("forgets that a range was too long after another choice", async () => {
    const { user } = openPage(
      "period=custom&from=2026-01-05&to=2026-01-20",
      OWN_RANGE,
    );
    await enter(user, "From", "01/15/2023");
    expect(screen.getByRole("alert")).toBeVisible();

    await choose(user, "Last 7 days");
    await choose(user, "Own range");

    expect(screen.getByRole("textbox", { name: "From" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the day fields when the page comes back with another choice", async () => {
    const { user, rerender } = openPage("period=30d", LAST_30_DAYS);
    await choose(user, "Own range");
    await choose(user, "Last 7 days");

    rerender(filter({ choice: "7d", from: "2026-12-25", to: "2026-12-31" }));

    expect(screen.getByRole("combobox", { name: "Period" })).toHaveTextContent(
      "Last 7 days",
    );
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("follows the address when the browser goes back", () => {
    const { rerender } = openPage("period=30d", LAST_30_DAYS);

    rerender(filter(OWN_RANGE));

    expect(screen.getByRole("combobox", { name: "Period" })).toHaveTextContent(
      "Own range",
    );
    expect(screen.getByRole("textbox", { name: "From" })).toHaveValue(
      "01/05/2026",
    );
  });

  it.each([
    ["7d", "2026-12-25"],
    ["30d", "2026-12-02"],
    ["90d", "2026-10-03"],
    ["month", "2026-12-01"],
    ["year", "2026-01-01"],
  ] as const)(
    "shows the other filters of the page after the period for %s",
    (choice, from) => {
      openPageWithOtherFilters({ choice, from, to: "2026-12-31" });

      expect(controlsOfTheRow()).toEqual([["Period"], ["Branch"], ["Model"]]);
    },
  );

  it("shows the other filters in the same row after the days of an own range", () => {
    openPageWithOtherFilters(OWN_RANGE);

    expectOtherFiltersAfterTheDays();
  });

  it("keeps the other filters in the row when the range is too long", async () => {
    const user = openPageWithOtherFilters(OWN_RANGE);

    await enter(user, "From", "01/15/2023");

    expect(screen.getByRole("alert")).toBeVisible();
    expectOtherFiltersAfterTheDays();
  });

  it("keeps the other filters after a change to an own range", async () => {
    const user = openPageWithOtherFilters(LAST_30_DAYS);

    await choose(user, "Own range");

    expectOtherFiltersAfterTheDays();
  });
});
