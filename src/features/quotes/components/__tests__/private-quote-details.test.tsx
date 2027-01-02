import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { QuoteDetails } from "../../contracts/quote.types";
import { QuoteDetailsView } from "../quote-details";
import {
  DRAFT,
  FIRST_OF_TWO,
  PRIVATE_DRAFT,
  PRIVATE_ERASED,
  WITHOUT_CUSTOMER,
} from "./quote-data";
import { open, region } from "./quotes-ui-fixture";

const SENT_VERSION = { ...FIRST_OF_TWO.current, sentTo: "Anna Nowak" };

function openDetails(quote: QuoteDetails) {
  open(<QuoteDetailsView quote={quote} />);
}

function labels() {
  return within(region("Quote"))
    .getAllByRole("term")
    .map(({ textContent }) => textContent);
}

function customer(): HTMLElement {
  const value = within(region("Quote")).getByText("Customer", {
    selector: "dt",
  }).nextElementSibling;
  if (!(value instanceof HTMLElement)) {
    throw new Error("The customer has no value");
  }
  return value;
}

describe("the customer on the page of a quote", () => {
  it("is the company with its recipient, as before", () => {
    openDetails(DRAFT);

    expect(labels()).toEqual([
      "Company",
      "Recipient",
      "Valid until",
      "Salesperson",
    ]);
    expect(
      screen.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000301",
    );
  });

  it.each([
    ["a draft", PRIVATE_DRAFT],
    ["a sent version", { ...PRIVATE_DRAFT, current: SENT_VERSION }],
  ])("is the private person with a link for %s", (_, quote) => {
    openDetails(quote);

    expect(
      within(customer()).getByRole("link", { name: "Anna Nowak" }),
    ).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
    expect(labels()).not.toContain("Company");
    expect(labels()).not.toContain("Recipient");
    expect(labels()).toContain("Salesperson");
  });

  it("is named as missing when the quote lost it", () => {
    openDetails(WITHOUT_CUSTOMER);

    expect(customer()).toHaveTextContent(/^No customer$/);
    expect(within(region("Quote")).queryByRole("link")).toBeNull();
    expect(labels()).not.toContain("Company");
    expect(labels()).not.toContain("Recipient");
  });

  it("is named as removed, without a link, for a draft", () => {
    openDetails(PRIVATE_ERASED);

    expect(customer()).toHaveTextContent(/^Personal data removed$/);
    expect(within(region("Quote")).queryByRole("link")).toBeNull();
    expect(labels()).not.toContain("Company");
    expect(labels()).not.toContain("Recipient");
  });

  it("keeps the name from the copy, without a link, for a sent version after the data was removed", () => {
    openDetails({ ...PRIVATE_ERASED, current: SENT_VERSION });

    expect(customer()).toHaveTextContent(/^Anna Nowak$/);
    expect(within(region("Quote")).queryByRole("link")).toBeNull();
    expect(labels()).not.toContain("Company");
    expect(labels()).not.toContain("Recipient");
  });
});
