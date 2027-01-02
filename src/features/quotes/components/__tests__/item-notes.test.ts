import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";
import type { QuoteItemView } from "../../contracts/quote.types";
import { itemNotes } from "../item-notes";

const MESSAGES = { en: { quotes: english }, pl: { quotes: polish } };

type Noted = Pick<QuoteItemView, "isAvailable" | "before">;

const SAME = {
  versionNumber: 1,
  name: null,
  unitPrice: null,
  taxRateName: null,
};

function notes(
  fields: Partial<Noted>,
  locale: keyof typeof MESSAGES = "en",
): string[] {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "quotes",
  });
  return itemNotes(
    t as unknown as Parameters<typeof itemNotes>[0],
    { isAvailable: true, before: null, ...fields },
    { currency: "PLN", locale },
  ).map((note) => note.replaceAll("\u00a0", " "));
}

describe("the notes of an item", () => {
  it("are none when nothing changed", () => {
    expect(notes({})).toEqual([]);
    expect(notes({ before: SAME })).toEqual([]);
  });

  it.each<[Partial<typeof SAME> | object, string]>([
    [{ unitPrice: "100" }, "Price in version 1: PLN 100.00"],
    [{ unitPrice: "0" }, "Price in version 1: PLN 0.00"],
    [{ name: "Old cable" }, "Name in version 1: Old cable"],
    [{ taxRateName: "Standard" }, "Tax in version 1: Standard"],
  ])("for %j are only %s", (fields, text) => {
    expect(notes({ before: { ...SAME, ...fields } })).toEqual([text]);
  });

  it("name the version and every change, in the language of the page", () => {
    const made = notes(
      {
        before: {
          versionNumber: 3,
          name: "Kabel",
          unitPrice: "1234.5",
          taxRateName: "VAT 23%",
        },
      },
      "pl",
    );

    expect(made).toHaveLength(3);
    expect(made).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Cena w wersji 3: 1\s?234,50 zł$/),
        "Nazwa w wersji 3: Kabel",
        "Podatek w wersji 3: VAT 23%",
      ]),
    );
  });

  it("say that the product is gone", () => {
    expect(notes({ isAvailable: false })).toEqual([
      "This product is no longer available. Choose another one or remove the item.",
    ]);
  });
});
