import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { current } = vi.hoisted(() => ({
  current: { params: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));
vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/set-prices-command",
  async () => (await import("./price-ui-fixture")).priceCommandFiles.setPrices,
);

import type { PriceFilters } from "../../contracts/price-list.schemas";
import {
  button,
  navigate,
  prepareBrowser,
  shownLines,
} from "./catalog-ui-fixture";
import {
  LARGE_DESK,
  PAINT,
  priceOf,
  product,
  quantityOf,
  resetPriceUi,
  SMALL_DESK,
} from "./price-ui-fixture";
import { openPrices } from "./prices-editor-fixture";

const PATH = "/catalog/price-lists/0190a000-0000-7000-8000-000000000101";

beforeAll(prepareBrowser);

beforeEach(() => {
  current.params = new URLSearchParams();
  resetPriceUi();
});

describe("the search of the prices of a list", () => {
  it("looks for a product by code or name, from the first page", async () => {
    current.params = new URLSearchParams("page=3&missing=true");
    const user = openPrices([PAINT]);

    await user.type(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
      "desk{Enter}",
    );

    expect(navigate.mock.calls).toEqual([[`${PATH}?missing=true&search=desk`]]);
  });

  it("shows only products without a price after a click", async () => {
    current.params = new URLSearchParams("page=3&search=desk");
    const user = openPrices([PAINT], { filters: { search: "desk" } });
    expect(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
    ).toHaveValue("desk");
    expect(button("Without a price")).toHaveAttribute("aria-pressed", "false");

    await user.click(button("Without a price"));

    expect(navigate.mock.calls).toEqual([[`${PATH}?search=desk&missing=true`]]);
  });

  it("shows all products again after a second click", async () => {
    current.params = new URLSearchParams("missing=true");
    const user = openPrices([LARGE_DESK], { filters: { missing: true } });
    expect(button("Without a price")).toHaveAttribute("aria-pressed", "true");

    await user.click(button("Without a price"));

    expect(navigate.mock.calls).toEqual([[PATH]]);
  });

  it("has pages", async () => {
    const user = openPrices([PAINT], { total: 51 });

    await user.click(button("Next"));

    expect(navigate.mock.calls).toEqual([[`${PATH}?page=2`]]);
  });
});

describe("prices without any product", () => {
  it.each([
    ["No products yet.", {}],
    ["No product matches the search.", { search: "zzz" }],
    ["No product matches the search.", { missing: true }],
  ] satisfies [string, Partial<PriceFilters>][])(
    "say “%s” with the filters %o",
    (text, filters) => {
      openPrices([], { filters });

      expect(
        ["No products yet.", "No product matches the search."].filter(
          (known) => screen.queryByText(known) !== null,
        ),
      ).toEqual([text]);
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
      expect(screen.queryByRole("list", { name: "Prices" })).toBeNull();
      expect(
        screen.getByRole("searchbox", { name: "Search by code or name" }),
      ).toBeVisible();
    },
  );
});

describe("prices for a person who may not change them", () => {
  it("are texts with the steps of quantity and “No price”", () => {
    openPrices([SMALL_DESK, LARGE_DESK, PAINT], {
      canEdit: false,
      list: { currency: "EUR" },
    });

    expect(shownLines(screen.getByRole("list", { name: "Prices" }))).toEqual([
      "Oak desk, Small",
      "DESK-S",
      "€20.00",
      "from 100: €13.50",
      "Oak desk, Large",
      "DESK-L",
      "No price",
      "Paint",
      "RED",
      "€1.05",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
    ).toBeVisible();
    expect(button("Without a price")).toBeVisible();
    expect(button("Next")).toBeInTheDocument();
  });
});

describe("prices for a person who may change them", () => {
  it("are fields with the saved quantities, the unit and the currency", () => {
    openPrices([SMALL_DESK, LARGE_DESK, PAINT], { list: { currency: "EUR" } });

    const desk = product(/^Oak desk, Small/);
    expect(
      desk.getAllByRole("textbox").map((field) => field.getAttribute("value")),
    ).toEqual(["0", "20.00", "100", "13.50"]);
    expect(quantityOf(/^Oak desk, Small/, 1)).toHaveAccessibleDescription(
      "pcs",
    );
    expect(priceOf(/^Oak desk, Small/, 1)).toHaveAccessibleDescription("€");
    expect(quantityOf(/^Paint/)).toHaveAccessibleDescription("l");
    expect(desk.getByText("DESK-S")).toBeVisible();
    expect(screen.queryByRole("list", { name: "Prices" })).toBeNull();
    expect(screen.queryByText("No price")).toBeNull();
  });

  it("have one empty price from 0 for a product without a price", () => {
    openPrices([LARGE_DESK]);

    expect(
      product(/^Oak desk, Large/)
        .getAllByRole("textbox")
        .map((field) => field.getAttribute("value")),
    ).toEqual(["0", ""]);
    expect(
      product(/^Oak desk, Large/).queryByRole("button", { name: /^Remove/ }),
    ).toBeNull();
  });

  it("are in a section with a heading", () => {
    openPrices([PAINT]);

    const section = screen.getAllByRole("region", { name: "Prices" })[0];
    expect(
      within(section).getByRole("heading", { name: "Prices" }),
    ).toBeVisible();
  });
});
