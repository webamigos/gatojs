import { describe, expect, it } from "vitest";
import { changedProductFields, hasSameVariants } from "../product-changes";
import { assertCodesDiffer } from "../save-variants";
import { changedSettings } from "../settings";
import { variantLabel } from "../variant-label";

const PRODUCT = {
  name: "Cable",
  description: null,
  unitId: "unit-1",
  taxRateId: "rate-1",
  variants: [
    { id: "variant-1", code: "A1", name: "10 m" },
    { id: "variant-2", code: "A2", name: "20 m" },
  ],
};
const [FIRST, SECOND] = PRODUCT.variants as [
  (typeof PRODUCT.variants)[0],
  (typeof PRODUCT.variants)[0],
];

const SETTINGS = {
  currency: "PLN",
  defaultTaxRateId: "rate-1",
  defaultUnitId: "unit-1",
  defaultMinMarginPercent: "12.5",
};

describe("the changed fields of a product", () => {
  it("are none for the same values", () => {
    expect(changedProductFields(PRODUCT, structuredClone(PRODUCT))).toEqual([]);
  });

  it("are in the order of the fields", () => {
    expect(
      changedProductFields(PRODUCT, {
        variants: [],
        taxRateId: "rate-2",
        unitId: "unit-2",
        description: "Copper",
        name: "Wire",
      }),
    ).toEqual(["name", "description", "unitId", "taxRateId", "variants"]);
  });

  it.each([
    ["a code in another case", [{ ...FIRST, code: "a1" }, SECOND]],
    ["a name", [FIRST, { ...SECOND, name: "25 m" }]],
    ["the order", [SECOND, FIRST]],
    ["a new one", [FIRST, SECOND, { code: "A3", name: "30 m" }]],
  ])("have the variants for %s", (_name, variants) => {
    expect(changedProductFields(PRODUCT, { ...PRODUCT, variants })).toEqual([
      "variants",
    ]);
  });
});

describe("the variants of a form", () => {
  const added = { code: "A3", name: "30 m" };
  const foreign = { id: "variant-9", code: "A9", name: "90 m" };

  it.each([
    ["in another order", [SECOND, FIRST], true],
    ["with a new one", [FIRST, added, SECOND], true],
    ["without one", [FIRST], false],
    ["with a new one in the place of one", [FIRST, added], false],
    ["with a foreign one", [FIRST, SECOND, foreign], false],
    ["with a foreign one in the place of one", [FIRST, foreign], false],
    ["with one twice", [FIRST, SECOND, FIRST], false],
    ["with one twice in the place of another", [FIRST, FIRST], false],
  ])("%s match the saved product or not", (_name, typed, isSame) => {
    expect(hasSameVariants(PRODUCT.variants, typed)).toBe(isSame);
  });
});

describe("the changed settings", () => {
  const saved = { ...SETTINGS, version: "2027-03-01T10:00:00.000Z" };

  it("are none for the same values", () => {
    expect(changedSettings(saved, SETTINGS)).toEqual([]);
  });

  it("are in the order of the fields", () => {
    expect(
      changedSettings(saved, {
        defaultMinMarginPercent: null,
        defaultUnitId: null,
        defaultTaxRateId: null,
        currency: "EUR",
      }),
    ).toEqual([
      "currency",
      "defaultTaxRateId",
      "defaultUnitId",
      "defaultMinMarginPercent",
    ]);
  });
});

describe("the codes of one form", () => {
  it("must differ in more than case and spaces at the ends", () => {
    expect(() =>
      assertCodesDiffer([{ code: "A1" }, { code: "B1" }, { code: "a1 " }]),
    ).toThrow(expect.objectContaining({ code: "catalog.code-taken" }));
  });

  it("can have a space inside", () => {
    expect(() =>
      assertCodesDiffer([{ code: "A1" }, { code: "A 1" }]),
    ).not.toThrow();
  });
});

describe("the label of a variant", () => {
  it("is the name of the product, with the one of the variant when it has one", () => {
    expect(variantLabel("Cable", null)).toBe("Cable");
    expect(variantLabel("Cable", "10 m")).toBe("Cable, 10 m");
  });
});
