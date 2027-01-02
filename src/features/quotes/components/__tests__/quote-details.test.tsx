import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { QuoteDetails } from "../../contracts/quote.types";
import { ArchivedNotice } from "../archived-notice";
import { QuoteDetailsView } from "../quote-details";
import { DRAFT } from "./quote-data";
import { open, region, type Locale } from "./quotes-ui-fixture";

function openDetails(quote: QuoteDetails = DRAFT, locale: Locale = "en") {
  open(<QuoteDetailsView quote={quote} />, { locale });
}

function itemWith(name: string): HTMLElement {
  const item = screen.getByText(name).closest<HTMLElement>("li, tr");
  if (item === null) {
    throw new Error(`${name} is not in a list or a table of items`);
  }
  return item;
}

describe("the page of a quote", () => {
  it("has the company and the person, with links to them, the day and the salesperson", () => {
    openDetails();

    expect(
      screen.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000301",
    );
    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
    expect(region("Quote")).toHaveTextContent("Valid until");
    expect(region("Quote")).toHaveTextContent("Apr 15, 2027");
    expect(region("Quote")).toHaveTextContent("Olga Owner");
  });

  it("has a dash for a person and a salesperson that are missing", () => {
    openDetails({ ...DRAFT, person: null, owner: null });

    expect(screen.getAllByText("–").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("link", { name: "Anna Kowalska" })).toBeNull();
  });

  it("has every item with its amount, discount, tax and price list", () => {
    openDetails();

    const cable = itemWith("Copper cable");
    for (const text of [
      "CAB-1",
      "2 m × €100.00",
      "Discount 10%",
      "Tax: Full",
      "Price list: Standard",
      "€180.00",
    ]) {
      expect(cable).toHaveTextContent(text);
    }
  });

  it("has no price list for an item typed by hand, and shows its description", () => {
    openDetails();

    const delivery = itemWith("Delivery");
    for (const text of ["To the door", "1 pcs × €20.00", "Tax: Reduced"]) {
      expect(delivery).toHaveTextContent(text);
    }
    expect(delivery).not.toHaveTextContent("Price list");
    expect(delivery).not.toHaveTextContent("null");
  });

  it("has the items in the order of the quote", () => {
    openDetails();

    expect(region("Items").textContent).toMatch(/Copper cable[\s\S]*Delivery/);
  });

  it("has the saved totals with the tax of each rate", () => {
    openDetails();

    for (const text of [
      "€200.00",
      "Tax Full of €180.00",
      "€41.40",
      "Tax Reduced of €20.00",
      "€1.60",
      "€243.00",
    ]) {
      expect(region("Totals")).toHaveTextContent(text);
    }
  });

  it("has the texts as they were typed", () => {
    openDetails({
      ...DRAFT,
      current: { ...DRAFT.current, introduction: "<b>Good</b> morning" },
    });

    for (const text of [
      "<b>Good</b> morning",
      "Paid in 14 days",
      "Asks for more",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("has no texts when none was typed", () => {
    openDetails({
      ...DRAFT,
      current: {
        ...DRAFT.current,
        introduction: null,
        terms: null,
        internalNote: null,
      },
    });

    expect(region("Totals")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Texts" })).toBeNull();
    expect(screen.queryByText("Texts")).toBeNull();
  });

  it("has only the terms when only they were typed", () => {
    openDetails({
      ...DRAFT,
      current: { ...DRAFT.current, introduction: null, internalNote: null },
    });

    const texts = within(region("Texts"));
    expect(
      texts.getAllByRole("term").map(({ textContent }) => textContent),
    ).toEqual(["Terms"]);
    expect(
      texts.getAllByRole("definition").map(({ textContent }) => textContent),
    ).toEqual(["Paid in 14 days"]);
  });

  it("is in the language of the page", () => {
    openDetails(DRAFT, "pl");

    expect(region("Oferta")).toHaveTextContent("15 kwi 2027");
    expect(itemWith("Copper cable")).toHaveTextContent("2 m × 100,00 €");
    expect(itemWith("Copper cable")).toHaveTextContent("Rabat 10%");
    expect(region("Podsumowanie")).toHaveTextContent("243,00 €");
  });
});

describe("the notice about an archived quote", () => {
  it.each([
    ["en", "Archived on 3/1/27"],
    ["pl", "Zarchiwizowano 3/1/27"],
  ] as const)("has the day in %s", (locale, text) => {
    open(<ArchivedNotice archivedOn="3/1/27" />, { locale });

    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
