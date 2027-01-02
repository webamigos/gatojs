import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { QuoteDetails } from "../../contracts/quote.types";
import { QuoteDetailsView } from "../quote-details";
import { DRAFT, FIRST_OF_TWO } from "./quote-data";
import { ANNA_ID, open, region } from "./quotes-ui-fixture";

const PRIVATE_DRAFT: QuoteDetails = { ...DRAFT, company: null };
const PRIVATE_SENT: QuoteDetails = { ...FIRST_OF_TWO, company: null };

function openDetails(quote: QuoteDetails) {
  open(<QuoteDetailsView quote={quote} />);
}

describe("the customer of a private quote that was sent", () => {
  it("is the name from the copy, with a link while the person has the same name", () => {
    openDetails(PRIVATE_SENT);

    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
    expect(region("Quote")).toHaveTextContent("Customer");
    expect(region("Quote")).not.toHaveTextContent("Recipient");
  });

  it.each([
    ["has another name now", { id: ANNA_ID, name: "Anna Zielinska" }],
    ["has no personal data any more", { id: ANNA_ID, name: "" }],
    ["is gone from the quote", null],
  ])("is only text when the person %s", (_name, person) => {
    openDetails({ ...PRIVATE_SENT, person });

    expect(region("Quote")).toHaveTextContent("Anna Kowalska");
    expect(screen.queryByRole("link")).toBeNull();
    expect(region("Quote")).not.toHaveTextContent(
      /Zielinska|Personal data removed|No customer/,
    );
  });
});

describe("the customer of a private draft", () => {
  it("is the person whom the quote has now, with a link", () => {
    openDetails(PRIVATE_DRAFT);

    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
  });

  it.each([
    ["Personal data removed", { id: ANNA_ID, name: "" }],
    ["No customer", null],
  ])("is: %s", (text, person) => {
    openDetails({ ...PRIVATE_DRAFT, person });

    expect(region("Quote")).toHaveTextContent(text);
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("the items of a private quote inside the app", () => {
  it.each([
    ["a draft", PRIVATE_DRAFT],
    ["a sent version", PRIVATE_SENT],
  ])(
    "have no amount with tax and no note about rounding: %s",
    (_name, quote) => {
      openDetails(quote);

      expect(region("Items")).toHaveTextContent("€180.00");
      expect(document.body).not.toHaveTextContent(
        /with tax|Tax is counted|undefined|null/,
      );
    },
  );
});
