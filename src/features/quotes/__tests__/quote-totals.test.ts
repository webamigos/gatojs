import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  countItems,
  quoteTotals,
  type CountedItem,
} from "../services/quote-totals";

const TOO_LARGE = { name: "DomainError", code: "quotes.amount-too-large" };

function item(
  quantity: string,
  unitPrice: string,
  discountPercent = "0",
  taxPercent = "23",
  taxRateId = `rate-${taxPercent}`,
): CountedItem {
  return { quantity, unitPrice, discountPercent, taxRateId, taxPercent };
}

describe("the amounts of a quote", () => {
  it("round each item, and the tax once for a rate", () => {
    expect(
      quoteTotals([item("3", "19.99", "10"), item("7", "4.35")], 2),
    ).toEqual({
      items: ["53.97", "30.45"],
      rates: [{ taxRateId: "rate-23", net: "84.42", tax: "19.42" }],
      net: "84.42",
      tax: "19.42",
      gross: "103.84",
    });
  });

  it("count the tax of each rate alone", () => {
    expect(
      quoteTotals(
        [item("3", "19.99", "10"), item("7", "4.35", "0", "8", "rate-8")],
        2,
      ),
    ).toEqual({
      items: ["53.97", "30.45"],
      rates: [
        { taxRateId: "rate-23", net: "53.97", tax: "12.41" },
        { taxRateId: "rate-8", net: "30.45", tax: "2.44" },
      ],
      net: "84.42",
      tax: "14.85",
      gross: "99.27",
    });
  });

  it("use a price with more decimals than the currency has", () => {
    expect(quoteTotals([item("1000", "0.0375")], 2)).toMatchObject({
      items: ["37.5"],
      net: "37.5",
      tax: "8.63",
      gross: "46.13",
    });
  });

  it("are whole in a currency without decimals", () => {
    expect(quoteTotals([item("3", "333", "5", "10")], 0)).toMatchObject({
      items: ["949"],
      net: "949",
      tax: "95",
      gross: "1044",
    });
  });

  it("keep a rate of 0 percent", () => {
    expect(quoteTotals([item("1", "200", "0", "0", "rate-exempt")], 2)).toEqual(
      {
        items: ["200"],
        rates: [{ taxRateId: "rate-exempt", net: "200", tax: "0" }],
        net: "200",
        tax: "0",
        gross: "200",
      },
    );
  });

  it("do not join two rates with the same percent", () => {
    expect(
      quoteTotals(
        [
          item("1", "0.1", "0", "23", "rate-a"),
          item("1", "0.1", "0", "23", "rate-b"),
        ],
        2,
      ),
    ).toMatchObject({
      rates: [
        { taxRateId: "rate-a", net: "0.1", tax: "0.02" },
        { taxRateId: "rate-b", net: "0.1", tax: "0.02" },
      ],
      tax: "0.04",
      gross: "0.24",
    });
  });

  it("join items of one rate that are not next to each other", () => {
    expect(
      quoteTotals(
        [
          item("1", "0.1", "0", "23", "rate-a"),
          item("1", "1", "0", "8", "rate-b"),
          item("1", "0.1", "0", "23", "rate-a"),
        ],
        2,
      ),
    ).toMatchObject({
      rates: [
        { taxRateId: "rate-a", net: "0.2", tax: "0.05" },
        { taxRateId: "rate-b", net: "1", tax: "0.08" },
      ],
      net: "1.2",
      tax: "0.13",
      gross: "1.33",
    });
  });

  it.each([
    ["0.005", "0.01"],
    ["0.0049", "0"],
    ["0.015", "0.02"],
    ["0.025", "0.03"],
    ["1.005", "1.01"],
  ])("round the price %s half up to %s", (price, net) => {
    expect(quoteTotals([item("1", price, "0", "0")], 2)).toMatchObject({
      items: [net],
      net,
    });
  });

  it("are the sum of rounded items and not a rounded sum", () => {
    expect(
      quoteTotals(
        [item("1", "0.005", "0", "0"), item("1", "0.005", "0", "0")],
        2,
      ),
    ).toMatchObject({ items: ["0.01", "0.01"], net: "0.02", gross: "0.02" });
  });

  it("round once, after the discount", () => {
    expect(quoteTotals([item("3", "0.333", "50", "0")], 2)).toMatchObject({
      items: ["0.5"],
      net: "0.5",
    });
    expect(quoteTotals([item("1", "0.99", "0.51", "0")], 2)).toMatchObject({
      net: "0.98",
    });
  });

  it("are zero with a discount of 100 percent", () => {
    expect(quoteTotals([item("3", "19.99", "100")], 2)).toMatchObject({
      items: ["0"],
      net: "0",
      tax: "0",
      gross: "0",
    });
  });

  it("are exact where a number of JavaScript is not", () => {
    expect(
      quoteTotals([item("999999999", "999.9999", "0", "0")], 2),
    ).toMatchObject({ net: "999999899000" });
    expect(
      quoteTotals([item("0.001", "123456789012.34", "0", "0")], 2),
    ).toMatchObject({ net: "123456789.01" });
  });
});

describe("the amounts in a currency", () => {
  it.each([
    ["PLN", "1.24", "0.29", "1.53"],
    ["JPY", "1", "0", "1"],
    ["KWD", "1.235", "0.284", "1.519"],
  ])("have the decimals of %s", (currency, net, tax, gross) => {
    expect(countItems([item("1", "1.2351")], currency)).toMatchObject({
      net,
      tax,
      gross,
    });
  });

  it("can be exactly the largest one", () => {
    expect(
      countItems([item("1", "999999999999.99", "0", "0")], "PLN"),
    ).toMatchObject({ net: "999999999999.99", gross: "999999999999.99" });
    expect(
      countItems(
        [item("1", "499999999999.99", "0", "100"), item("1", "0.01", "0", "0")],
        "PLN",
      ),
    ).toMatchObject({ gross: "999999999999.99" });
    expect(
      countItems([item("1", "999999999999.994", "0", "0")], "PLN"),
    ).toMatchObject({ net: "999999999999.99" });
  });

  it.each([
    ["an item", [item("1", "1000000000000", "0", "0")]],
    ["an item after rounding", [item("1", "999999999999.995", "0", "0")]],
    ["a typed price of the spec", [item("2", "500000000000000")]],
    [
      "the net of small items",
      [item("1", "999999999999.99", "0", "0"), item("1", "0.01", "0", "0")],
    ],
    ["the gross alone", [item("1", "900000000000")]],
    ["the tax", [item("1", "600000000000", "0", "200")]],
  ])("are refused when %s is above the limit", (_name, items) => {
    expect(() => countItems(items, "PLN")).toThrow(
      expect.objectContaining(TOO_LARGE),
    );
  });

  it("are not refused for a large price with a full discount", () => {
    expect(
      countItems([item("999", "999999999999999", "100")], "PLN"),
    ).toMatchObject({ net: "0", gross: "0" });
  });
});

const countedItem = fc
  .record({
    quantity: fc.integer({ min: 1, max: 999_999 }),
    price: fc.integer({ min: 0, max: 99_999_999 }),
    discount: fc.integer({ min: 0, max: 10_000 }),
    rate: fc.constantFrom("23", "8", "5.5", "0"),
  })
  .map(({ quantity, price, discount, rate }) =>
    item(
      (quantity / 1000).toFixed(3),
      (price / 10_000).toFixed(4),
      (discount / 100).toFixed(2),
      rate,
    ),
  );
const countedItems = fc.array(countedItem, { minLength: 1, maxLength: 15 });

function hundredths(amount: string): bigint {
  const [whole = "", fraction = ""] = amount.split(".");
  return BigInt(`${whole}${fraction.padEnd(2, "0")}`);
}

function sumOf(amounts: string[]): bigint {
  return amounts.reduce((sum, amount) => sum + hundredths(amount), BigInt(0));
}

describe("the amounts of any quote", () => {
  test.prop([countedItems])("add up", (items) => {
    const totals = quoteTotals(items, 2);

    expect(totals.items).toHaveLength(items.length);
    expect(hundredths(totals.net)).toBe(sumOf(totals.items));
    expect(hundredths(totals.net)).toBe(
      sumOf(totals.rates.map(({ net }) => net)),
    );
    expect(hundredths(totals.tax)).toBe(
      sumOf(totals.rates.map(({ tax }) => tax)),
    );
    expect(hundredths(totals.gross)).toBe(
      hundredths(totals.net) + hundredths(totals.tax),
    );
  });

  test.prop([
    countedItems.chain((items) =>
      fc.tuple(
        fc.constant(items),
        fc.shuffledSubarray(items, {
          minLength: items.length,
          maxLength: items.length,
        }),
      ),
    ),
  ])("do not depend on the order of the items", ([items, shuffled]) => {
    const { net, tax, gross } = quoteTotals(items, 2);

    expect(quoteTotals(shuffled, 2)).toMatchObject({ net, tax, gross });
  });
});
