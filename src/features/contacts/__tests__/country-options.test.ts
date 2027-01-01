import { describe, expect, it } from "vitest";
import { countryName, countryOptions } from "../country-options";

function shown(locale: string, codes: string[]): string[] {
  return countryOptions(locale)
    .filter(({ value }) => codes.includes(value))
    .map(({ label }) => label);
}

describe("the name of a country", () => {
  it.each([
    ["PL", "en", "Poland"],
    ["PL", "pl", "Polska"],
    ["PL", "de", "Polen"],
    ["DE", "pl", "Niemcy"],
  ])("of %s in %s is %s", (code, locale, name) => {
    expect(countryName(code, locale)).toBe(name);
  });

  it("is the code itself for a code without a country", () => {
    expect(countryName("QQ", "en")).toBe("QQ");
  });
});

describe("the countries to choose from", () => {
  it("are all 249, each once, with the code as the value", () => {
    const options = countryOptions("en");

    expect(options).toHaveLength(249);
    expect(new Set(options.map(({ value }) => value)).size).toBe(249);
    expect(options).toContainEqual({ value: "PL", label: "Poland" });
    expect(options).toContainEqual({ value: "US", label: "United States" });
  });

  it("are in the order of their names in the language of the page", () => {
    expect(shown("en", ["AL", "AF", "AX", "DE", "ES"])).toEqual([
      "Afghanistan",
      "Åland Islands",
      "Albania",
      "Germany",
      "Spain",
    ]);
    expect(shown("pl", ["LV", "LU", "MK", "LT"])).toEqual([
      "Litwa",
      "Luksemburg",
      "Łotwa",
      "Macedonia Północna",
    ]);
  });
});
