import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { ShownQuote } from "../../contracts/customer-quote.types";
import { CustomerQuoteView } from "../customer-quote-view";
import { open, shownLines, type Locale } from "./quotes-ui-fixture";

const OPEN: ShownQuote = {
  state: "open",
  organizationName: "Acme",
  number: "Q/12/2027",
  versionNumber: 2,
  sentOn: "2027-03-01",
  validUntil: "2027-03-20",
  answeredOn: null,
  buyer: {
    name: "Northwind Traders",
    identifierValue: "PL5260001246",
    street: "Prosta 1",
    postalCode: "00-001",
    city: "Warszawa",
    country: "PL",
    person: { name: "Anna Nowak", email: "anna@northwind.example" },
  },
  introduction: "Good morning",
  terms: "Paid in 14 days",
  currency: "EUR",
  net: "1234.5",
  tax: "263.76",
  gross: "1498.26",
  items: [
    {
      code: "CAB-1",
      name: "Copper cable",
      description: "Ten meters",
      quantity: "2.5",
      unitName: "m",
      unitPrice: "400",
      discountPercent: "10",
      net: "900",
      taxRateName: "Full",
    },
    {
      code: null,
      name: "Delivery",
      description: null,
      quantity: "1",
      unitName: "pcs",
      unitPrice: "334.5",
      discountPercent: "0",
      net: "334.5",
      taxRateName: "Reduced",
    },
  ],
  rates: [
    { taxRateName: "Full", net: "900", tax: "207" },
    { taxRateName: "Reduced", net: "334.5", tax: "56.76" },
  ],
};

function openPage(quote: Partial<ShownQuote> = {}, locale: Locale = "en") {
  open(<CustomerQuoteView quote={{ ...OPEN, ...quote }} />, { locale });
}

function expectTexts(texts: readonly string[]): void {
  for (const text of texts) {
    expect(document.body).toHaveTextContent(text);
  }
}

describe("the quote that a customer sees", () => {
  it("has who sent it, its number, version and days, and for whom it is", () => {
    openPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Q/12/2027",
    );
    expectTexts([
      "Acme",
      "Version 2, sent on Mar 1, 2027",
      "This quote is valid until Mar 20, 2027.",
      "Prepared for",
      "Northwind Traders",
      "PL5260001246",
      "Prosta 1",
      "00-001",
      "Warszawa",
      "Anna Nowak",
      "Good morning",
      "Paid in 14 days",
    ]);
  });

  it("has every item and the sums with the tax of each rate", () => {
    openPage();

    expectTexts([
      "Copper cable",
      "CAB-1",
      "Ten meters",
      "2.5 m × €400.00",
      "Discount 10%",
      "Tax: Full",
      "€900.00",
      "1 pcs × €334.50",
      "Tax: Reduced",
      "Amounts of items are without tax.",
      "€1,234.50",
      "Tax Full of €900.00",
      "€207.00",
      "Tax Reduced of €334.50",
      "€56.76",
      "€1,498.26",
    ]);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(document.body.textContent).toMatch(/Copper cable[\s\S]*Delivery/);
  });

  it("is in Polish on the Polish page, with its days and amounts", () => {
    openPage({}, "pl");

    expectTexts([
      "Q/12/2027",
      "Wersja 2, wysłana 1 mar 2027",
      "Oferta jest ważna do 20 mar 2027.",
      "Przygotowana dla",
      "2,5 m × 400,00 €",
      "Kwoty pozycji są bez podatku.",
      "1498,26 €",
    ]);
    expect(document.body).not.toHaveTextContent(/€1,|Mar 1|valid until/);
  });

  it.each(["open", "expired", "accepted", "rejected"] as const)(
    "has no button, link or field yet: %s",
    (state) => {
      openPage({ state });

      for (const role of ["button", "link", "textbox", "checkbox"]) {
        expect(screen.queryByRole(role)).toBeNull();
      }
    },
  );

  it("has no empty place for what was not written", () => {
    openPage({
      sentOn: null,
      introduction: null,
      terms: null,
      buyer: {
        name: "Contoso",
        identifierValue: null,
        street: null,
        postalCode: null,
        city: null,
        country: null,
        person: null,
      },
    });

    expectTexts(["Contoso", "Version 2"]);
    expect(document.body).not.toHaveTextContent(/null|undefined|sent on/);
    expect(
      screen
        .queryAllByRole("region")
        .filter((place) => shownLines(place).length < 2),
    ).toEqual([]);
  });

  it("shows HTML in a text as text", () => {
    openPage({
      introduction: "<b>Good</b> <script>alert(1)</script>",
      terms: '<img src="x" onerror="alert(1)">',
    });

    expectTexts([
      "<b>Good</b> <script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
    ]);
    expect(document.body.querySelector("script, img, b")).toBeNull();
  });
});

describe("the state of a quote in words", () => {
  const ALL = [
    /is valid until/,
    /was valid until/,
    /was accepted/,
    /You rejected/,
    /outdated/,
  ];

  it.each<[Partial<ShownQuote>, string]>([
    [{}, "This quote is valid until Mar 20, 2027."],
    [
      { state: "expired" },
      "This quote was valid until Mar 20, 2027. Ask for a new one.",
    ],
    [
      { state: "accepted", answeredOn: "2027-03-05" },
      "This quote was accepted on Mar 5, 2027.",
    ],
    [{ state: "accepted", answeredOn: null }, "This quote was accepted."],
    [{ state: "rejected" }, "You rejected this quote."],
  ])("for %j is: %s", (quote, text) => {
    openPage(quote);

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(
      ALL.filter((state) => state.test(document.body.textContent ?? "")),
    ).toHaveLength(1);
    expectTexts(["Copper cable", "€1,498.26"]);
  });

  it.each<[Partial<ShownQuote>, string]>([
    [{ state: "expired" }, "Oferta była ważna do 20 mar 2027. Poproś o nową."],
    [
      { state: "accepted", answeredOn: "2027-03-05" },
      "Oferta została zaakceptowana 5 mar 2027.",
    ],
    [{ state: "rejected" }, "Oferta została odrzucona."],
  ])("for %j in Polish is: %s", (quote, text) => {
    openPage(quote, "pl");

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ["en", "This quote is outdated. Ask for the new version."],
    ["pl", "Ta oferta jest nieaktualna. Poproś o nową wersję."],
  ] as const)("for an outdated one is the only text: %s", (locale, text) => {
    open(<CustomerQuoteView quote={{ state: "outdated" }} />, { locale });

    expect(shownLines(document.body)).toEqual([text]);
  });
});
