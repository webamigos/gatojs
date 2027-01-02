import { describe, expect, it } from "vitest";
import { currencySchema } from "../contracts/settings.schemas";
import { currencyOptions } from "../currency-options";

function labelOf(code: string, locale: string): string | undefined {
  return currencyOptions(locale).find(({ value }) => value === code)?.label;
}

describe("the currencies to choose from", () => {
  it("are there once each, and every one can be saved", () => {
    const values = currencyOptions("en").map(({ value }) => value);

    expect(values).toEqual(expect.arrayContaining(["PLN", "EUR", "USD"]));
    expect(new Set(values).size).toBe(values.length);
    expect(
      values.filter((value) => !currencySchema.safeParse(value).success),
    ).toEqual([]);
  });

  it("have a name in the language of the page", () => {
    expect(labelOf("PLN", "en")).toMatch(/polish zloty/i);
    expect(labelOf("PLN", "pl")).toMatch(/złoty polski/i);
  });
});
