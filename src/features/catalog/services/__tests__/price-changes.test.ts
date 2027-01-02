import { describe, expect, it } from "vitest";
import { hasRepeatedStep, itemsOf, priceChanges } from "../price-changes";

const item = (variantId: string, minQuantity: string, unitPrice: string) => ({
  variantId,
  minQuantity,
  unitPrice,
});

const SAVED = [
  item("a", "0", "20"),
  item("a", "10", "15"),
  item("b", "0", "30"),
];

describe("the prices of a form as one list", () => {
  it("have the variant at each step", () => {
    expect(
      itemsOf([
        {
          variantId: "a",
          steps: [
            { minQuantity: "0", unitPrice: "20" },
            { minQuantity: "10", unitPrice: "15" },
          ],
        },
        { variantId: "b", steps: [] },
        { variantId: "c", steps: [{ minQuantity: "0", unitPrice: "5" }] },
      ]),
    ).toEqual([
      { variantId: "a", minQuantity: "0", unitPrice: "20" },
      { variantId: "a", minQuantity: "10", unitPrice: "15" },
      { variantId: "c", minQuantity: "0", unitPrice: "5" },
    ]);
  });

  it("are none without variants", () => {
    expect(itemsOf([])).toEqual([]);
  });
});

describe("a repeated step", () => {
  it.each([
    ["the same text", "1", "1"],
    ["another text of the same number", "1", "1.0"],
    ["zero written in two ways", "0", "0.000"],
  ])("is %s for one variant", (_name, one, other) => {
    expect(
      hasRepeatedStep([
        item("a", one, "20"),
        item("a", "5", "19"),
        item("a", other, "18"),
      ]),
    ).toBe(true);
  });

  it("is not the same step of two variants, or two steps with one price", () => {
    expect(
      hasRepeatedStep([
        item("a", "1", "20"),
        item("b", "1", "20"),
        item("a", "10", "20"),
        item("a", "1.1", "20"),
      ]),
    ).toBe(false);
    expect(hasRepeatedStep([])).toBe(false);
  });
});

describe("the changes of prices", () => {
  it("are none for the same prices in another order and with zeros at the end", () => {
    expect(
      priceChanges(SAVED, [
        item("b", "0.0", "30.00"),
        item("a", "10", "15"),
        item("a", "0", "20.0000"),
      ]),
    ).toEqual([]);
  });

  it("have the price before and after", () => {
    expect(
      priceChanges(SAVED, [
        item("a", "0", "21"),
        item("a", "10", "15"),
        item("b", "0", "30"),
      ]),
    ).toEqual([
      { variantId: "a", minQuantity: "0", before: "20", after: "21" },
    ]);
  });

  it("have nothing before an added price and nothing after a removed one", () => {
    expect(priceChanges([], [item("a", "0", "0")])).toEqual([
      { variantId: "a", minQuantity: "0", before: null, after: "0" },
    ]);
    expect(priceChanges([item("a", "0", "0")], [])).toEqual([
      { variantId: "a", minQuantity: "0", before: "0", after: null },
    ]);
  });

  it("of a moved step are one removed and one added price", () => {
    const changes = priceChanges(SAVED, [
      item("a", "0", "20"),
      item("a", "12", "15"),
      item("b", "0", "30"),
    ]);

    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { variantId: "a", minQuantity: "10", before: "15", after: null },
        { variantId: "a", minQuantity: "12", before: null, after: "15" },
      ]),
    );
  });

  it("do not mix the same step of two variants", () => {
    const changes = priceChanges(SAVED, [
      item("a", "0", "30"),
      item("a", "10", "15"),
      item("b", "0", "20"),
    ]);

    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { variantId: "a", minQuantity: "0", before: "20", after: "30" },
        { variantId: "b", minQuantity: "0", before: "30", after: "20" },
      ]),
    );
  });
});
