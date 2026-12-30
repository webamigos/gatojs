import IntlMessageFormat from "intl-messageformat";
import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";

const polishDays = pl.emails["waiting-digest"].days;
const englishDays = en.emails["waiting-digest"].days;

function pluralCases(message: string): string[] {
  return new IntlMessageFormat(message, "en")
    .getAst()
    .flatMap((element) =>
      "options" in element ? Object.keys(element.options) : [],
    )
    .sort();
}

describe("the waiting time in the digest e-mail", () => {
  it("has every Polish plural form and the exact case of today", () => {
    expect(pluralCases(polishDays)).toEqual([
      "=0",
      "few",
      "many",
      "one",
      "other",
    ]);
  });

  it.each([
    [0, "od dziś"],
    [1, "od 1 dnia"],
    [2, "od 2 dni"],
    [3, "od 3 dni"],
    [5, "od 5 dni"],
    [12, "od 12 dni"],
    [22, "od 22 dni"],
  ])("for %i days reads in Polish: %s", (days, text) => {
    expect(new IntlMessageFormat(polishDays, "pl").format({ days })).toBe(text);
  });

  it.each([
    [0, "since today"],
    [1, "for 1 day"],
    [3, "for 3 days"],
    [5, "for 5 days"],
  ])("for %i days reads in English: %s", (days, text) => {
    expect(new IntlMessageFormat(englishDays, "en").format({ days })).toBe(
      text,
    );
  });
});
