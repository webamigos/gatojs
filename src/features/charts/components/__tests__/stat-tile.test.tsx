import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import type { ChartValue } from "../../contracts/chart-value";
import { StatTile } from "../stat-tile";
import { chartsMessages, type ChartsLocale } from "./charts-messages";

type Props = ComponentProps<typeof StatTile>;
type Point = [x: number, y: number];

function renderTile(props: Partial<Props> = {}, locale: ChartsLocale = "en") {
  return render(
    <TestIntlProvider locale={locale} messages={chartsMessages[locale]}>
      <StatTile
        label="Revenue"
        value={120}
        format={{ kind: "number" }}
        {...props}
      />
    </TestIntlProvider>,
  ).container;
}

function arrowLine(container: HTMLElement): HTMLElement {
  const line = [
    ...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]'),
  ].find(({ textContent }) => /[↑↓]/.test(textContent ?? ""));
  if (line === undefined) {
    throw new Error("the change needs an arrow hidden from a screen reader");
  }
  return line;
}

function colorOf(element: Element | null): string {
  const color = /success|destructive|muted-foreground/.exec(
    element?.getAttribute("class") ?? "",
  )?.[0];
  if (color !== undefined || element === null) {
    return color ?? "none";
  }
  return colorOf(element.parentElement);
}

function pointsOf(text: string): Point[] {
  const numbers = (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  return numbers.flatMap((x, index): Point[] =>
    index % 2 === 0 ? [[x, numbers[index + 1]]] : [],
  );
}

function trendOf(container: HTMLElement): {
  lines: Point[][];
  viewBox: number[];
} {
  const svg = container.querySelector("svg");
  if (svg === null) {
    throw new Error("the tile has no line");
  }
  const polylines = [...svg.querySelectorAll("polyline")].map((line) =>
    pointsOf(line.getAttribute("points") ?? ""),
  );
  const paths = [...svg.querySelectorAll("path")].flatMap((line) => {
    const d = line.getAttribute("d") ?? "";
    expect(d).toMatch(/^[ML\d\s.,-]+$/);
    return d
      .split("M")
      .filter((part) => part.trim() !== "")
      .map(pointsOf);
  });
  return {
    lines: [...polylines, ...paths],
    viewBox: (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number),
  };
}

describe("the label and the value of StatTile", () => {
  it("are one description list", () => {
    const container = renderTile({
      value: "1500.5",
      format: { kind: "money", currency: "EUR" },
    });
    const list = container.querySelector("dl");

    expect(container.querySelectorAll("dl")).toHaveLength(1);
    expect(screen.getByText("Revenue").closest("dt")?.closest("dl")).toBe(list);
    expect(screen.getByText("€1,500.50").closest("dd")?.closest("dl")).toBe(
      list,
    );
  });

  it("follow the language", () => {
    renderTile(
      { value: "12345.5", format: { kind: "money", currency: "EUR" } },
      "pl",
    );

    expect(screen.getByText("12 345,50 €")).toBeInTheDocument();
  });

  it("show zero as zero", () => {
    renderTile({ value: 0 });

    expect(screen.getByText("0").closest("dd")).not.toBeNull();
    expect(screen.queryByText("No data")).toBeNull();
  });

  it.each([
    ["en", "No data"],
    ["pl", "Brak danych"],
  ] as const)("say in %s that there is no data", (locale, text) => {
    renderTile({ value: null }, locale);

    expect(screen.getByText(text).closest("dd")).not.toBeNull();
  });

  it("come with the hint", () => {
    renderTile({ hint: "Without tax" });

    expect(screen.getByText("Without tax")).toBeInTheDocument();
  });

  it("throw a RangeError for a text that is not a decimal", () => {
    expect(() => renderTile({ value: "abc" })).toThrow(RangeError);
  });
});

describe("the change of StatTile", () => {
  it.each([
    ["en", 120, 100, "↑ 20%", "20% more than in the previous period"],
    ["en", "80", "100", "↓ 20%", "20% less than in the previous period"],
    ["en", 1, 3, "↓ 66.7%", "66.7% less than in the previous period"],
    ["pl", 120, 100, "↑ 20%", "o 20% więcej niż w poprzednim okresie"],
    ["pl", 1, 3, "↓ 66,7%", "o 66,7% mniej niż w poprzednim okresie"],
  ] as const)(
    "in %s of %j against %j is %s for the eye and a sentence for a screen reader",
    (locale, value, previous, shown, read) => {
      const container = renderTile({ value, previous }, locale);

      expect(arrowLine(container).textContent?.replace(/\s+/g, " ")).toBe(
        shown,
      );
      const sentence = screen.getByText(read);
      expect(sentence).toHaveClass("sr-only");
      expect(sentence.closest('[aria-hidden="true"]')).toBeNull();
    },
  );

  it.each([
    ["en", 100, 100, "No change"],
    ["pl", 100, 100, "Bez zmian"],
    ["en", 100.04, 100, "No change"],
    ["en", 5, 0, "Nothing to compare with"],
    ["en", 5, null, "Nothing to compare with"],
    ["en", null, 5, "Nothing to compare with"],
    ["pl", 5, null, "Brak danych do porównania"],
  ] as const)(
    "in %s of %j against %j is only the text %s",
    (locale, value, previous, text) => {
      const container = renderTile({ value, previous }, locale);

      const line = screen.getByText(text);
      expect(line.closest('.sr-only, [aria-hidden="true"]')).toBeNull();
      expect(container.textContent).not.toMatch(/[↑↓]/);
    },
  );

  it("is not there without the previous value", () => {
    const container = renderTile({ goodDirection: "up" });

    expect(container.textContent).toBe("Revenue120");
  });

  it.each([
    ["up", 120, "success"],
    ["up", 80, "destructive"],
    ["down", 120, "destructive"],
    ["down", 80, "success"],
    ["none", 120, "muted-foreground"],
    ["none", 80, "muted-foreground"],
    [undefined, 120, "muted-foreground"],
    [undefined, 80, "muted-foreground"],
  ] as const)(
    "with the good direction %s and %d against 100 has the color %s",
    (goodDirection, value, color) => {
      const container = renderTile({ value, previous: 100, goodDirection });

      expect(colorOf(arrowLine(container))).toBe(color);
    },
  );

  it.each([
    [100, 100, "No change"],
    [5, null, "Nothing to compare with"],
  ])("has no good or bad color for %j against %j", (value, previous, text) => {
    renderTile({ value, previous, goodDirection: "up" });

    expect(colorOf(screen.getByText(text))).toBe("muted-foreground");
  });
});

describe("the line of StatTile", () => {
  it.each<[string, ChartValue[] | undefined]>([
    ["no trend", undefined],
    ["an empty trend", []],
    ["one value", [5]],
    ["one value among days without data", [null, 5, null]],
    ["only days without data", [null, null, null]],
  ])("is not drawn for %s", (_, trend) => {
    expect(renderTile({ trend }).querySelector("svg")).toBeNull();
  });

  it("is hidden from a screen reader", () => {
    const container = renderTile({ trend: [1, 2] });

    expect(
      container.querySelectorAll(
        'svg[aria-hidden="true"], [aria-hidden="true"] svg',
      ),
    ).toHaveLength(1);
    expect(container.textContent).toBe("Revenue120");
  });

  it("goes from left to right in equal steps, with a larger value higher", () => {
    const { lines, viewBox } = trendOf(renderTile({ trend: ["9", "10", -1] }));

    expect(lines).toHaveLength(1);
    const [[first, second, third]] = lines;
    expect(lines[0]).toHaveLength(3);
    expect(second[0]).toBeGreaterThan(first[0]);
    expect(third[0] - second[0]).toBeCloseTo(second[0] - first[0], 1);
    expect(second[1]).toBeLessThan(first[1]);
    expect(third[1]).toBeGreaterThan(first[1]);

    const [left, top, width, height] = viewBox;
    for (const [x, y] of lines[0]) {
      expect(x).toBeGreaterThanOrEqual(left);
      expect(x).toBeLessThanOrEqual(left + width);
      expect(y).toBeGreaterThanOrEqual(top);
      expect(y).toBeLessThanOrEqual(top + height);
    }
  });

  it.each<[ChartValue[], string[]]>([
    [[1, 3], ["0,30 100,2"]],
    [
      [1, null, 3],
      ["0,30 0,30", "100,2 100,2"],
    ],
    [[null, null, 1, 3, null], ["50,30 75,2"]],
  ])("draws %j as the lines %j", (trend, expected) => {
    const lines = renderTile({ trend }).querySelectorAll("polyline");

    expect([...lines].map((line) => line.getAttribute("points"))).toEqual(
      expected,
    );
  });

  it("has the first color of the charts", () => {
    expect(
      renderTile({ trend: [1, 2] }).querySelector("svg")?.outerHTML,
    ).toContain("--chart-1");
  });

  it("breaks at a day without data, which keeps its place", () => {
    const { lines } = trendOf(renderTile({ trend: [1, 2, null, 3, 4] }));

    expect(lines.map((line) => line.length)).toEqual([2, 2]);
    const [[first, second], [fourth]] = lines;
    expect(fourth[0] - second[0]).toBeCloseTo(2 * (second[0] - first[0]), 1);
  });

  it.each<[ChartValue[]]>([[[5, 5, 5]], [[0, 0, 0]], [["0.10", 0.1, "0.1"]]])(
    "is flat in the middle for %j",
    (trend) => {
      const { lines, viewBox } = trendOf(renderTile({ trend }));
      const middle = viewBox[1] + viewBox[3] / 2;

      expect(lines).toHaveLength(1);
      expect(lines[0].map(([, y]) => y)).toEqual([middle, middle, middle]);
    },
  );
});
