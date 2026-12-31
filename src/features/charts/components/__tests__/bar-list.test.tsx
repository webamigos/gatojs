import { render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import type { ChartValue } from "../../contracts/chart-value";
import { BarList } from "../bar-list";
import { chartsMessages, type ChartsLocale } from "./charts-messages";

type Props = ComponentProps<typeof BarList>;

const itemsOf = (...values: ChartValue[]): Props["items"] =>
  values.map((value, index) => ({
    key: `item-${index}`,
    label: `Item ${index}`,
    value,
  }));

function renderBars(props: Partial<Props> = {}, locale: ChartsLocale = "en") {
  return render(
    <TestIntlProvider locale={locale} messages={chartsMessages[locale]}>
      <BarList
        label="Cost by model"
        items={itemsOf(50, 100)}
        format={{ kind: "number" }}
        {...props}
      />
    </TestIntlProvider>,
  ).container;
}

const barsOf = (container: HTMLElement): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>('[style*="width"]'),
];

function widthsOf(container: HTMLElement): (number | null)[] {
  return within(container)
    .getAllByRole("listitem")
    .map((item) => {
      const [bar, ...others] = barsOf(item);
      expect(others).toEqual([]);
      if (bar === undefined) {
        return null;
      }
      expect(bar.style.width).toMatch(/^[\d.]+%$/);
      return Math.round(Number.parseFloat(bar.style.width) * 10) / 10;
    });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("BarList", () => {
  it("is an ordered list with a name and keeps the order it was given", () => {
    renderBars({
      items: [
        { key: "b", label: "Beta", value: 10 },
        { key: "c", label: "Gamma", value: 30 },
        { key: "a", label: "Alpha", value: 20 },
      ],
    });

    const list = screen.getByRole("list", { name: "Cost by model" });
    expect(list.tagName).toBe("OL");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent),
    ).toEqual([
      expect.stringMatching(/^Beta\s*10$/),
      expect.stringMatching(/^Gamma\s*30$/),
      expect.stringMatching(/^Alpha\s*20$/),
    ]);
  });

  it.each([
    ["en", "€1,500.50"],
    ["pl", "1500,50 €"],
  ] as const)("writes the value as text in %s", (locale, text) => {
    renderBars(
      { items: itemsOf("1500.5"), format: { kind: "money", currency: "EUR" } },
      locale,
    );

    expect(
      screen.getByText(text).closest('.sr-only, [aria-hidden="true"]'),
    ).toBeNull();
  });

  it.each<[ChartValue[], number | undefined, (number | null)[]]>([
    [[50, 100, 50], undefined, [50, 100, 50]],
    [["9", "10"], undefined, [90, 100]],
    [["0.30", 1.2, null], undefined, [25, 100, null]],
    [[1, 3], undefined, [33.3, 100]],
    [[50, 100], 200, [25, 50]],
    [[50, 300], 200, [25, 100]],
  ])("draws %j with the maximum %j as %j percent", (values, max, expected) => {
    expect(widthsOf(renderBars({ items: itemsOf(...values), max }))).toEqual(
      expected,
    );
  });

  it("draws no bar for zero and writes 0", () => {
    const container = renderBars({ items: itemsOf(0, 10) });

    expect(widthsOf(container)).toEqual([null, 100]);
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it.each([
    ["en", "No data"],
    ["pl", "Brak danych"],
  ] as const)("draws no bar for no data and says so in %s", (locale, text) => {
    const container = renderBars({ items: itemsOf(null, 10) }, locale);

    expect(widthsOf(container)).toEqual([null, 100]);
    expect(screen.getByText(text).closest("li")).toHaveTextContent("Item 0");
  });

  it.each<[ChartValue[], number | undefined]>([
    [[0, 0], undefined],
    [["0.00", 0], undefined],
    [[null, null], undefined],
    [[0, null], 0],
    [[5, 0], 0],
  ])("draws no bars for %j with the maximum %j", (values, max) => {
    const container = renderBars({ items: itemsOf(...values), max });

    expect(barsOf(container)).toEqual([]);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it.each([
    ["en", undefined, "No data"],
    ["pl", undefined, "Brak danych"],
    ["en", "No costs this month", "No costs this month"],
  ] as const)(
    "in %s without items and with the text %j says %s",
    (locale, emptyText, expected) => {
      const container = renderBars({ items: [], emptyText }, locale);

      expect(screen.getByText(expected)).toBeInTheDocument();
      expect(container.textContent).toBe(expected);
      expect(screen.queryAllByRole("listitem")).toEqual([]);
    },
  );

  it.each<[string, ChartValue]>([
    ["development", -5],
    ["development", "-0.5"],
    ["test", -5],
  ])("throws a RangeError in %s for %j", (nodeEnv, value) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", nodeEnv as "development" | "test");

    expect(() => renderBars({ items: itemsOf(value, 10) })).toThrow(RangeError);
  });

  it.each<[ChartValue, string]>([
    [-5, "-5"],
    ["-0.5", "-0.5"],
  ])("shows %j as text without a bar in production", (value, text) => {
    vi.stubEnv("NODE_ENV", "production");

    const container = renderBars({ items: itemsOf(value, 10) });

    expect(widthsOf(container)).toEqual([null, 100]);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("draws nothing when every value is negative in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(barsOf(renderBars({ items: itemsOf(-5, -10) }))).toEqual([]);
  });

  it.each([
    ["en", "/en/models/large"],
    ["pl", "/models/large"],
  ] as const)(
    "makes the name a link in %s only for an item with an address",
    (locale, address) => {
      renderBars(
        {
          items: [
            { key: "a", label: "Large", value: 10, href: "/models/large" },
            { key: "b", label: "Small", value: 5 },
          ],
        },
        locale,
      );

      expect(
        screen.getAllByRole("link").map((link) => link.getAttribute("href")),
      ).toEqual([address]);
      expect(screen.getByRole("link", { name: "Large" })).toBeInTheDocument();
    },
  );

  it.each([undefined, "/models/large"])(
    "wraps a long name with the address %j and never cuts it",
    (href) => {
      const label = "averylongnamewithoutspaces".repeat(8);
      renderBars({ items: [{ key: "a", label, value: 10, href }] });

      const name = screen.getByText(label);
      expect(name.closest(".wrap-anywhere")?.closest("li")).not.toBeNull();
      expect(name.closest(".truncate, .whitespace-nowrap")).toBeNull();
    },
  );

  it("has one color for all bars", () => {
    const container = renderBars({ items: itemsOf(1, 2, 3, 4, 5, 6, 7) });
    const bars = barsOf(container);

    expect(bars).toHaveLength(7);
    for (const bar of bars) {
      expect(bar.outerHTML).toContain("--chart-1");
    }
    expect(container.innerHTML).not.toMatch(/--chart-([2-6]|other)/);
  });
});
