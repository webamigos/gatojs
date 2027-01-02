import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);

import type {
  PriceListDetails,
  ProductPriceList,
} from "../../contracts/price.types";
import { ArchivedNotice } from "../archived-notice";
import { BackToList } from "../back-to-list";
import { PriceListSummary } from "../price-list-summary";
import { ProductPrices } from "../product-prices";
import { inCatalogApp, shownLines, type Locale } from "./catalog-ui-fixture";
import {
  PARTNERS_ID,
  resetPriceUi,
  SPRING_ID,
  STANDARD,
  STANDARD_ID,
  SUMMER_ID,
  WHOLESALE_ID,
} from "./price-ui-fixture";

const NOBODY =
  "This list gives no price to anybody. Choose everyone or a group.";

function lines(content: React.ReactNode, locale: Locale = "en"): string[] {
  const { container } = render(inCatalogApp(content, { locale }));
  return shownLines(container);
}

function summaryOf(list: Partial<PriceListDetails>, locale?: Locale) {
  return lines(<PriceListSummary list={{ ...STANDARD, ...list }} />, locale);
}

beforeEach(resetPriceUi);

describe("the summary of a price list", () => {
  it("has the currency, the customers and the days, without a warning", () => {
    expect(summaryOf({})).toEqual([
      "Price list",
      "Currency",
      "PLN",
      "For whom",
      "Everyone",
      "Valid",
      "Always",
    ]);
  });

  it("names everyone and every group", () => {
    expect(
      summaryOf({
        groups: [
          { id: PARTNERS_ID, name: "Partners" },
          { id: WHOLESALE_ID, name: "Wholesale" },
        ],
        validFrom: "2027-03-01",
        validTo: "2027-03-31",
      }).slice(3),
    ).toEqual([
      "For whom",
      "Everyone, Partners, Wholesale",
      "Valid",
      "Mar 1, 2027 – Mar 31, 2027",
    ]);
  });

  it("warns that a list for nobody gives no price", () => {
    expect(summaryOf({ forEveryone: false })).toEqual([
      NOBODY,
      "Price list",
      "Currency",
      "PLN",
      "For whom",
      "Nobody",
      "Valid",
      "Always",
    ]);
  });

  it("has no such warning for a list with a group only", () => {
    expect(
      summaryOf({
        forEveryone: false,
        groups: [{ id: WHOLESALE_ID, name: "Wholesale" }],
      }),
    ).not.toContain(NOBODY);
  });

  it("warns about each list with the same first day, with a link to it", () => {
    const shown = summaryOf({
      sameStart: [
        { id: SPRING_ID, name: "Spring" },
        { id: SUMMER_ID, name: "Summer" },
      ],
    });

    expect(shown.slice(0, 4)).toEqual([
      "Spring",
      "begins on the same day for the same customers. Where both have a price, the list made later wins.",
      "Summer",
      "begins on the same day for the same customers. Where both have a price, the list made later wins.",
    ]);
    expect(
      screen
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Spring", "/catalog/price-lists/0190a000-0000-7000-8000-000000000102"],
      ["Summer", "/catalog/price-lists/0190a000-0000-7000-8000-000000000103"],
    ]);
  });

  it("is in Polish for a Polish address", () => {
    expect(summaryOf({ forEveryone: false }, "pl")).toEqual([
      "Ten cennik nikomu nie daje ceny. Wybierz wszystkich albo grupę.",
      "Cennik",
      "Waluta",
      "PLN",
      "Dla kogo",
      "Nikt",
      "Obowiązuje",
      "Zawsze",
    ]);
  });
});

const IN_STANDARD: ProductPriceList = {
  priceListId: STANDARD_ID,
  priceListName: "Standard",
  currency: "EUR",
  variants: [
    {
      code: "DESK-S",
      name: "Small",
      steps: [
        { minQuantity: "0", unitPrice: "1.2" },
        { minQuantity: "100", unitPrice: "1.05" },
        { minQuantity: "2.5", unitPrice: "0.0125" },
      ],
    },
    {
      code: "DESK-L",
      name: "Large",
      steps: [{ minQuantity: "10", unitPrice: "0" }],
    },
  ],
};

const IN_SPRING: ProductPriceList = {
  priceListId: SPRING_ID,
  priceListName: "Spring",
  currency: "USD",
  variants: [
    { code: "DESK", name: null, steps: [{ minQuantity: "0", unitPrice: "7" }] },
  ],
};

describe("the prices of a product in all lists", () => {
  it("has every list with its variants and their steps of quantity", () => {
    expect(lines(<ProductPrices lists={[IN_STANDARD, IN_SPRING]} />)).toEqual([
      "Prices",
      "Standard",
      "Small · DESK-S",
      "€1.20",
      "from 100: €1.05",
      "from 2.5: €0.0125",
      "Large · DESK-L",
      "from 10: €0.00",
      "Spring",
      "DESK",
      "$7.00",
    ]);
  });

  it("links each list to its page", () => {
    lines(<ProductPrices lists={[IN_STANDARD, IN_SPRING]} />);

    expect(screen.getByRole("link", { name: "Standard" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000101",
    );
    expect(screen.getByRole("link", { name: "Spring" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000102",
    );
  });

  it("says that no list has the product", () => {
    expect(lines(<ProductPrices lists={[]} />)).toEqual([
      "Prices",
      "No price list has this product.",
    ]);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("writes amounts and texts in Polish for a Polish address", () => {
    expect(
      lines(<ProductPrices lists={[IN_STANDARD]} />, "pl").map((line) =>
        line.replaceAll(/\s/g, " "),
      ),
    ).toEqual([
      "Ceny",
      "Standard",
      "Small · DESK-S",
      "1,20 €",
      "od 100: 1,05 €",
      "od 2,5: 0,0125 €",
      "Large · DESK-L",
      "od 10: 0,00 €",
    ]);
  });
});

describe("the small parts of the pages of the catalog", () => {
  it.each([
    ["products", "Products", "/catalog/products"],
    ["price-lists", "Price lists", "/catalog/price-lists"],
  ] as const)("has a way back to %s", (list, name, href) => {
    render(inCatalogApp(<BackToList list={list} />));

    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  });

  it("says when a record was archived", () => {
    expect(lines(<ArchivedNotice archivedOn="3/1/27, 8:00 AM" />)).toEqual([
      "Archived on 3/1/27, 8:00 AM",
    ]);
  });
});
