import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type {
  CustomerItem,
  ShownQuote,
} from "../../contracts/customer-quote.types";
import { CustomerQuoteView } from "../customer-quote-view";
import { open, region, shownLines, type Locale } from "./quotes-ui-fixture";

const WINDOW: CustomerItem = {
  code: "WIN-1",
  name: "Window",
  description: null,
  quantity: "1",
  unitName: "pcs",
  unitPrice: "1000",
  discountPercent: "10",
  net: "900",
  gross: "1107",
  taxRateName: "Full",
};

const DELIVERY: CustomerItem = {
  code: null,
  name: "Delivery",
  description: null,
  quantity: "1",
  unitName: "pcs",
  unitPrice: "20",
  discountPercent: "0",
  net: "20",
  gross: "20",
  taxRateName: "Exempt",
};

const HOME: ShownQuote = {
  state: "open",
  organizationName: "Acme",
  number: "Q/12/2027",
  versionNumber: 1,
  sentOn: "2027-03-01",
  validUntil: "2027-03-20",
  answeredOn: null,
  buyer: {
    kind: "person",
    name: "Anna Nowak",
    identifierValue: null,
    street: "Lipowa 5",
    postalCode: "00-001",
    city: "Warszawa",
    country: "PL",
    person: null,
  },
  introduction: null,
  terms: null,
  currency: "EUR",
  net: "920",
  tax: "207",
  gross: "1127.01",
  items: [WINDOW, DELIVERY],
  rates: [
    { taxRateName: "Full", net: "900", tax: "207" },
    { taxRateName: "Exempt", net: "20", tax: "0" },
  ],
};

const COMPANY: ShownQuote = {
  ...HOME,
  buyer: { ...HOME.buyer, kind: "company", name: "Northwind Traders" },
  items: [
    { ...WINDOW, gross: null },
    { ...DELIVERY, gross: null },
  ],
};

const WITHOUT_ADDRESS = {
  ...HOME.buyer,
  street: null,
  postalCode: null,
  city: null,
  country: null,
};

function openPage(quote: ShownQuote = HOME, locale: Locale = "en") {
  open(<CustomerQuoteView quote={quote} />, { locale });
}

describe("the quote that a private person sees", () => {
  it.each([
    [
      "en",
      "€900.00",
      "€1,107.00 with tax",
      "€20.00 with tax",
      "Amounts of items are without tax.",
      "Tax is counted from the sum, so the items may differ from the total by a rounding.",
    ],
    [
      "pl",
      "900,00 €",
      "1107,00 € z podatkiem",
      "20,00 € z podatkiem",
      "Kwoty pozycji są bez podatku.",
      "Podatek liczymy od sumy, więc suma pozycji może różnić się od kwoty do zapłaty przez zaokrąglenie.",
    ],
  ] as const)(
    "has each item without and with tax, and two notes below them: %s",
    (locale, net, withTax, exempt, netNote, roundingNote) => {
      openPage(HOME, locale);

      const [first, second, ...others] = screen.getAllByRole("listitem");
      expect(others).toEqual([]);
      expect(first).toHaveTextContent(net);
      expect(first).toHaveTextContent(withTax);
      expect(second).toHaveTextContent(exempt);
      for (const text of [netNote, roundingNote]) {
        expect(document.body).toHaveTextContent(text);
        expect(first).not.toHaveTextContent(text);
        expect(second).not.toHaveTextContent(text);
      }
      const page = document.body.textContent ?? "";
      expect(page.indexOf(netNote)).toBeGreaterThan(page.indexOf("Delivery"));
      expect(page.indexOf(roundingNote)).toBeGreaterThan(
        page.indexOf("Delivery"),
      );
    },
  );

  it("has the saved total and not the sum of the items with tax", () => {
    openPage();

    expect(document.body).toHaveTextContent("€1,127.01");
    expect(document.body).not.toHaveTextContent("€1,127.00");
  });

  it.each(["expired", "accepted", "rejected"] as const)(
    "has the amounts with tax also when it is %s",
    (state) => {
      openPage({ ...HOME, state });

      expect(screen.getAllByText(/with tax/)).toHaveLength(2);
      expect(document.body).toHaveTextContent("Tax is counted from the sum");
    },
  );

  it.each<[string, Locale, ShownQuote["buyer"], string[]]>([
    [
      "the address in English",
      "en",
      HOME.buyer,
      ["Prepared for", "Anna Nowak", "Lipowa 5", "00-001 Warszawa", "Poland"],
    ],
    [
      "the address in Polish",
      "pl",
      HOME.buyer,
      [
        "Przygotowana dla",
        "Anna Nowak",
        "Lipowa 5",
        "00-001 Warszawa",
        "Polska",
      ],
    ],
    [
      "only the name without an address",
      "en",
      WITHOUT_ADDRESS,
      ["Prepared for", "Anna Nowak"],
    ],
  ])("is prepared for the person, with %s", (_name, locale, buyer, lines) => {
    openPage({ ...HOME, buyer }, locale);

    const place = region(lines[0] ?? "");
    expect(shownLines(place)).toEqual(lines);
    expect(place.querySelectorAll("p:empty")).toHaveLength(0);
  });
});

describe("the same quote that a company sees", () => {
  it.each(["en", "pl"] as const)(
    "has no amount with tax at an item and no note about rounding: %s",
    (locale) => {
      openPage(COMPANY, locale);

      expect(screen.getAllByRole("listitem")).toHaveLength(2);
      expect(document.body).toHaveTextContent(
        /Amounts of items are without tax\.|Kwoty pozycji są bez podatku\./,
      );
      expect(document.body).not.toHaveTextContent(
        /with tax|z podatkiem|Tax is counted|Podatek liczymy|null/,
      );
    },
  );
});
