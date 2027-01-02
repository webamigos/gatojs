import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);

import type { QuoteDetails } from "../../contracts/quote.types";
import { VersionsCard } from "../versions-card";
import { FIRST_OF_TWO, TWO_VERSIONS } from "./quote-data";
import { open, region, type Locale } from "./quotes-ui-fixture";

function openCard(quote: QuoteDetails, locale: Locale = "en") {
  open(<VersionsCard quote={quote} />, { locale });
}

function links(title = "Versions") {
  return within(region(title)).getAllByRole("link");
}

describe("the card with the versions of a quote", () => {
  it("has a link to each one, the newest first, and the plain address for the current one", () => {
    openCard(TWO_VERSIONS);

    expect(links().map((link) => link.getAttribute("href"))).toEqual([
      "/quotes/0190a000-0000-7000-8000-000000000001",
      "/quotes/0190a000-0000-7000-8000-000000000001?version=1",
    ]);
    expect(links()[0]).toHaveTextContent("Version 2");
    expect(links()[1]).toHaveTextContent("Version 1");
  });

  it.each([
    ["the current", TWO_VERSIONS, ["page", null]],
    ["an older", FIRST_OF_TWO, [null, "page"]],
  ] as const)("marks %s one when it is shown", (_name, quote, marks) => {
    openCard(quote);

    expect(links().map((link) => link.getAttribute("aria-current"))).toEqual(
      marks,
    );
  });

  it("links the accepted older one by the plain address, and the newer one by its number", () => {
    openCard({ ...FIRST_OF_TWO, currentVersionNumber: 1 });

    expect(links().map((link) => link.getAttribute("href"))).toEqual([
      "/quotes/0190a000-0000-7000-8000-000000000001?version=2",
      "/quotes/0190a000-0000-7000-8000-000000000001",
    ]);
  });

  it.each([
    [
      "en",
      "Versions",
      ["Draft", "€243.00", "Apr 15, 2027", "Sent", "€110.70", "Mar 20, 2027"],
    ],
    [
      "pl",
      "Wersje",
      ["Szkic", "243,00 €", "15 kwi 2027", "110,70 €", "20 mar 2027"],
    ],
  ] as const)(
    "has the status, the gross amount and the last day of each in %s",
    (locale, title, texts) => {
      openCard(TWO_VERSIONS, locale);

      for (const text of texts) {
        expect(region(title)).toHaveTextContent(text);
      }
      expect(screen.queryByText(/null|undefined/)).toBeNull();
    },
  );
});
