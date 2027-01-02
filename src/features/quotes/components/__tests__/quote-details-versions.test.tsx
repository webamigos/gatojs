import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { QuoteDetails } from "../../contracts/quote.types";
import { QuoteDetailsView } from "../quote-details";
import {
  CABLE_ITEM,
  DELIVERY_ITEM,
  FIRST_OF_TWO,
  TWO_VERSIONS,
} from "./quote-data";
import { open, region, type Locale } from "./quotes-ui-fixture";

const LOST =
  "The recipient of the previous version is no longer available. Choose another one.";

function openDetails(
  quote: QuoteDetails,
  current: Partial<QuoteDetails["current"]> = {},
  locale: Locale = "en",
) {
  open(
    <QuoteDetailsView
      quote={{ ...quote, current: { ...quote.current, ...current } }}
    />,
    { locale },
  );
}

const personLink = () => screen.queryByRole("link", { name: /Anna|Ewa/ });

describe("the items of a new version", () => {
  it("say what they were in the version before", () => {
    openDetails(TWO_VERSIONS, {
      items: [
        {
          ...CABLE_ITEM,
          before: {
            versionNumber: 1,
            name: "Old cable",
            unitPrice: "90",
            taxRateName: "Old rate",
          },
        },
        DELIVERY_ITEM,
      ],
    });

    for (const text of [
      "Price in version 1: €90.00",
      "Name in version 1: Old cable",
      "Tax in version 1: Old rate",
    ]) {
      expect(screen.getAllByText(text)).toHaveLength(1);
    }
  });

  it("say that a product is gone", () => {
    openDetails(TWO_VERSIONS, {
      items: [{ ...CABLE_ITEM, isAvailable: false }, DELIVERY_ITEM],
    });

    expect(
      screen.getAllByText(
        "This product is no longer available. Choose another one or remove the item.",
      ),
    ).toHaveLength(1);
  });

  it("say nothing when nothing changed", () => {
    openDetails(TWO_VERSIONS);

    expect(region("Items")).not.toHaveTextContent("in version");
    expect(region("Items")).not.toHaveTextContent("no longer available");
  });
});

describe("the recipient", () => {
  it.each([
    ["en", LOST],
    [
      "pl",
      "Odbiorca poprzedniej wersji nie jest już dostępny. Wybierz inną osobę.",
    ],
  ] as const)("that is gone is named as such in %s", (locale, text) => {
    openDetails(
      { ...TWO_VERSIONS, person: null },
      { hasLostPerson: true },
      locale,
    );

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("that was never there is only a dash", () => {
    openDetails({ ...TWO_VERSIONS, person: null });

    expect(screen.queryByText(LOST)).toBeNull();
    expect(region("Quote")).toHaveTextContent("–");
  });

  it("of a draft is the person of the quote, with a link", () => {
    openDetails(TWO_VERSIONS);

    expect(personLink()).toHaveTextContent("Anna Kowalska");
  });

  it("of a sent version is a link when the quote has the same person", () => {
    openDetails(FIRST_OF_TWO);

    expect(personLink()).toHaveTextContent("Anna Kowalska");
    expect(personLink()).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
  });

  it.each([
    [
      "another person",
      { id: "0190a000-0000-7000-8000-000000000402", name: "Ewa Adamska" },
    ],
    ["no person", null],
  ])(
    "of a sent version is only text when the quote has %s now",
    (_name, person) => {
      openDetails({ ...FIRST_OF_TWO, person });

      expect(region("Quote")).toHaveTextContent("Anna Kowalska");
      expect(personLink()).toBeNull();
      expect(screen.queryByText("Ewa Adamska")).toBeNull();
    },
  );

  it("of a version sent to nobody is not the person whom the quote has now", () => {
    openDetails(FIRST_OF_TWO, { sentTo: null });

    expect(screen.queryByText("Anna Kowalska")).toBeNull();
    expect(region("Quote")).toHaveTextContent("–");
  });
});
