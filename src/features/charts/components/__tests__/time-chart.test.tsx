import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import type { ChartValue } from "../../contracts/chart-value";
import type { ChartSeries } from "../../plotted-series";
import type { TimeChartPlotProps } from "../time-chart-plot";

const { drawn } = vi.hoisted(() => ({ drawn: [] as unknown[] }));

vi.mock("../time-chart-plot", () => ({
  TimeChartPlot: (props: unknown) => {
    drawn.push(props);
    return <div data-testid="plot" />;
  },
}));

import { TimeChart } from "../time-chart";
import { chartsMessages, type ChartsLocale } from "./charts-messages";

type Props = ComponentProps<typeof TimeChart>;

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31"];
const LAST_ONE = "The last visible series cannot be hidden";

function series(
  key: string,
  label: string,
  values: readonly ChartValue[] = [1, 2, 3],
): ChartSeries {
  return { key, label, values };
}

const CHAT = series("chat", "Chat", ["1.5", null, 0]);
const SEARCH = series("search", "Search", [4, 5, 6]);

function chart(props: Partial<Props> = {}, locale: ChartsLocale = "en") {
  return (
    <TestIntlProvider locale={locale} messages={chartsMessages[locale]}>
      <TimeChart
        title="Cost of AI"
        kind="line"
        step="day"
        days={DAYS}
        series={[CHAT, SEARCH]}
        format={{ kind: "money", currency: "EUR" }}
        {...props}
      />
    </TestIntlProvider>
  );
}

async function renderChart(
  props: Partial<Props> = {},
  locale: ChartsLocale = "en",
) {
  const { rerender } = render(chart(props, locale));
  await screen.findByTestId("plot");
  return { user: userEvent.setup(), rerender };
}

function plot(): TimeChartPlotProps {
  return drawn.at(-1) as TimeChartPlotProps;
}

const plottedColors = () => plot().series.map(({ key, color }) => [key, color]);

const legend = (name: string) => screen.getByRole("button", { name });

function rowsOf(table: HTMLElement): (string | null)[][] {
  return within(table)
    .getAllByRole<HTMLTableRowElement>("row")
    .map(({ cells }) => [...cells].map(({ textContent }) => textContent));
}

beforeEach(() => {
  drawn.length = 0;
});

describe("the plot of TimeChart", () => {
  it("gets the kind, the format and the values with their gaps", async () => {
    await renderChart({ kind: "stacked", series: [CHAT] });

    expect(plot()).toMatchObject({
      kind: "stacked",
      format: { kind: "money", currency: "EUR" },
      series: [{ key: "chat", label: "Chat", values: ["1.5", null, 0] }],
    });
  });

  it.each([
    ["en", "day", "2026-12-31", "Dec 31", "Dec 31, 2026"],
    ["en", "week", "2026-12-28", "Dec 28", "Dec 28, 2026"],
    ["en", "month", "2026-12-01", "Dec 2026", "Dec 2026"],
    ["pl", "day", "2026-12-31", "31 gru", "31 gru 2026"],
  ] as const)(
    "gets the texts of a point in %s for the step %s",
    async (locale, step, day, label, title) => {
      await renderChart(
        { step, days: [day], series: [series("chat", "Chat", [1])] },
        locale,
      );

      expect(plot().points).toEqual([{ label, title }]);
    },
  );
});

describe("the legend of TimeChart", () => {
  it("is not there for one series", async () => {
    await renderChart({ series: [CHAT] });

    expect(screen.queryByRole("button", { name: "Chat" })).toBeNull();
  });

  it("hides a series, keeps the color of the next one and shows it again", async () => {
    const { user } = await renderChart();
    expect(legend("Chat")).toHaveAttribute("aria-pressed", "true");

    await user.click(legend("Chat"));

    expect(legend("Chat")).toHaveAttribute("aria-pressed", "false");
    expect(legend("Search")).toHaveAttribute("aria-pressed", "true");
    expect(plottedColors()).toEqual([["search", "--chart-2"]]);

    await user.click(legend("Chat"));

    expect(legend("Chat")).toHaveAttribute("aria-pressed", "true");
    expect(plottedColors()).toEqual([
      ["chat", "--chart-1"],
      ["search", "--chart-2"],
    ]);
  });

  it("does not hide the last visible series and says why", async () => {
    const { user } = await renderChart();
    expect(legend("Search")).not.toHaveAttribute("aria-disabled", "true");
    expect(legend("Search")).not.toHaveAccessibleDescription(LAST_ONE);

    await user.click(legend("Chat"));

    expect(legend("Search")).toHaveAttribute("aria-disabled", "true");
    expect(legend("Search")).toHaveAccessibleDescription(LAST_ONE);

    await user.click(legend("Search"));

    expect(legend("Search")).toHaveAttribute("aria-pressed", "true");
    expect(plottedColors()).toEqual([["search", "--chart-2"]]);
  });

  it("shows a hidden series when new data has only that one", async () => {
    const { user, rerender } = await renderChart();
    await user.click(legend("Chat"));

    rerender(chart({ series: [CHAT] }));

    expect(plottedColors()).toEqual([["chat", "--chart-1"]]);
  });
});

describe("the table of TimeChart", () => {
  it("opens with a row for each step and keeps a hidden series", async () => {
    const { user } = await renderChart();
    const open = screen.getByRole("button", { name: "Show as a table" });
    await user.click(legend("Chat"));
    expect(open).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("table")).toBeNull();

    await user.click(open);

    expect(open).toHaveAttribute("aria-expanded", "true");
    const table = screen.getByRole("table", { name: "Cost of AI" });
    expect(table.querySelector("caption")).toHaveTextContent("Cost of AI");
    expect(rowsOf(table)).toEqual([
      ["Day", "Chat", "Search"],
      ["Dec 29, 2026", "€1.50", "€4.00"],
      ["Dec 30, 2026", "No data", "€5.00"],
      ["Dec 31, 2026", "€0.00", "€6.00"],
    ]);

    await user.click(open);

    expect(screen.queryByRole("table")).toBeNull();
  });

  it("has every series that the plot puts in Other", async () => {
    const { user } = await renderChart({
      kind: "stacked",
      step: "month",
      days: ["2026-12-01"],
      series: ["A", "B", "C", "D", "E", "F", "G", "H"].map((label) =>
        series(label, label, [1]),
      ),
      format: { kind: "number" },
    });
    expect(legend("Other")).toHaveAttribute("aria-pressed", "true");
    expect(plot().series).toHaveLength(7);

    await user.click(screen.getByRole("button", { name: "Show as a table" }));

    expect(rowsOf(screen.getByRole("table"))).toEqual([
      ["Month", "A", "B", "C", "D", "E", "F", "G", "H"],
      ["Dec 2026", "1", "1", "1", "1", "1", "1", "1", "1"],
    ]);
  });
});

describe("the texts of TimeChart", () => {
  it.each([
    [
      "en",
      "day",
      ["2026-12-30", "2026-12-31"],
      "From Dec 30, 2026 to Dec 31, 2026. Highest: 7 on Dec 31, 2026. Lowest: 3 on Dec 30, 2026.",
    ],
    [
      "en",
      "month",
      ["2026-11-01", "2026-12-01"],
      "From Nov 2026 to Dec 2026. Highest: 7 in Dec 2026. Lowest: 3 in Nov 2026.",
    ],
    [
      "pl",
      "day",
      ["2026-12-30", "2026-12-31"],
      "Od 30 gru 2026 do 31 gru 2026. Najwięcej: 7 (31 gru 2026). Najmniej: 3 (30 gru 2026).",
    ],
  ] as const)(
    "tell a screen reader the title and the summary in %s by %s",
    async (locale, step, days, sentence) => {
      await renderChart(
        {
          step,
          days: [...days],
          series: [series("chat", "Chat", [3, 7])],
          format: { kind: "number" },
        },
        locale,
      );

      expect(
        screen.getByRole("figure", { name: "Cost of AI" }),
      ).toHaveAccessibleDescription(sentence);
    },
  );

  it.each([
    [
      "en",
      "day",
      ["2026-12-30", "2026-12-31"],
      "From Dec 30, 2026 to Dec 31, 2026. Highest: 6 on Dec 31, 2026 (Search). Lowest: 1 on Dec 30, 2026 (Chat).",
    ],
    [
      "en",
      "month",
      ["2026-11-01", "2026-12-01"],
      "From Nov 2026 to Dec 2026. Highest: 6 in Dec 2026 (Search). Lowest: 1 in Nov 2026 (Chat).",
    ],
    [
      "pl",
      "day",
      ["2026-12-30", "2026-12-31"],
      "Od 30 gru 2026 do 31 gru 2026. Najwięcej: 6 (Search, 31 gru 2026). Najmniej: 1 (Chat, 30 gru 2026).",
    ],
    [
      "pl",
      "month",
      ["2026-11-01", "2026-12-01"],
      "Od lis 2026 do gru 2026. Najwięcej: 6 (Search, gru 2026). Najmniej: 1 (Chat, lis 2026).",
    ],
  ] as const)(
    "name the series of the highest and the lowest value of several lines in %s by %s",
    async (locale, step, days, sentence) => {
      await renderChart(
        {
          step,
          days: [...days],
          series: [
            series("chat", "Chat", [1, 3]),
            series("search", "Search", [4, 6]),
          ],
          format: { kind: "number" },
        },
        locale,
      );

      expect(
        screen.getByRole("figure", { name: "Cost of AI" }),
      ).toHaveAccessibleDescription(sentence);
    },
  );

  it("count a hidden series in the sums of a stacked chart", async () => {
    const sentence =
      "From Dec 29, 2026 to Dec 31, 2026. Highest: €6.00 on Dec 31, 2026. Lowest: €5.00 on Dec 30, 2026.";
    const { user } = await renderChart({ kind: "stacked" });
    const figure = screen.getByRole("figure", { name: "Cost of AI" });
    expect(figure).toHaveAccessibleDescription(sentence);

    await user.click(legend("Chat"));

    expect(legend("Chat")).toHaveAttribute("aria-pressed", "false");
    expect(figure).toHaveAccessibleDescription(sentence);
  });

  it("are in Polish", async () => {
    const { user } = await renderChart({ step: "week" }, "pl");
    await user.click(legend("Chat"));
    expect(legend("Search")).toHaveAccessibleDescription(
      "Nie można ukryć ostatniej widocznej serii",
    );

    await user.click(screen.getByRole("button", { name: "Pokaż jako tabelę" }));

    expect(rowsOf(screen.getByRole("table"))[0]).toEqual([
      "Tydzień",
      "Chat",
      "Search",
    ]);
    expect(screen.getByRole("cell", { name: "Brak danych" })).toBeVisible();
  });
});

describe("TimeChart without values", () => {
  it.each<[string, Partial<Props>, string]>([
    [
      "no days",
      { days: [], series: [series("a", "A", []), series("b", "B", [])] },
      "No data",
    ],
    [
      "only days without data",
      {
        series: [
          series("a", "A", [null, null, null]),
          series("b", "B", [null, null, null]),
        ],
      },
      "No data",
    ],
    ["no series", { series: [], emptyText: "No calls yet" }, "No calls yet"],
  ])("shows a text and no chart for %s", async (_, props, text) => {
    const { rerender } = await renderChart();
    drawn.length = 0;

    rerender(chart(props));

    expect(screen.getByText("Cost of AI")).toBeVisible();
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByTestId("plot")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(drawn).toEqual([]);
  });

  it("draws zeros", async () => {
    await renderChart({ series: [series("a", "A", [0, 0, 0])] });

    expect(plot().series[0].values).toEqual([0, 0, 0]);
    expect(screen.queryByText("No data")).toBeNull();
  });
});
