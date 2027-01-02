import { describe, expect, it } from "vitest";
import { saveTaxRateSchema, saveUnitSchema } from "../dictionary.schemas";
import { createProductSchema, updateProductSchema } from "../product.schemas";
import { updateSettingsSchema } from "../settings.schemas";

const ID = "0190a000-0000-7000-8000-0000000000c1";
const VERSION = "2027-03-01T10:00:00.000Z";

const UNIT = { name: "pcs", quantityDigits: 0 };
const RATE = { name: "Standard", percent: "23" };
const PRODUCT = {
  name: "Cable",
  description: "",
  unitId: ID,
  taxRateId: ID,
  variants: [{ code: "A1", name: "" }],
};
const SETTINGS = {
  version: null,
  currency: "PLN",
  defaultTaxRateId: null,
  defaultUnitId: null,
};

function variants(count: number, name = "10 m") {
  return Array.from({ length: count }, (_, index) => ({
    code: `A${index}`,
    name,
  }));
}

describe("a unit", () => {
  it.each([
    { name: "a".repeat(20) },
    { quantityDigits: 0 },
    { quantityDigits: 3 },
    { id: ID },
  ])("can have %j", (fields) => {
    expect(saveUnitSchema.safeParse({ ...UNIT, ...fields }).success).toBe(true);
  });

  it.each([
    { name: " " },
    { name: "a".repeat(21) },
    { name: "a\u0000b" },
    { quantityDigits: -1 },
    { quantityDigits: 4 },
    { quantityDigits: 1.5 },
    { quantityDigits: "1" },
    { id: "pcs" },
  ])("cannot have %j", (fields) => {
    expect(saveUnitSchema.safeParse({ ...UNIT, ...fields }).success).toBe(
      false,
    );
  });
});

describe("a tax rate", () => {
  it.each([
    [{ name: "a".repeat(40), percent: "100" }, true],
    [{ name: "a".repeat(41), percent: "23" }, false],
    [{ name: "", percent: "23" }, false],
    [{ name: "Standard" }, false],
    [{ name: "Standard", id: ID }, true],
    [{ ...RATE, id: ID }, false],
    [{ ...RATE, percent: "100.01" }, false],
    [{ ...RATE, percent: 23 }, false],
  ])("as %j is accepted: %s", (input, accepted) => {
    expect(saveTaxRateSchema.safeParse(input).success).toBe(accepted);
  });
});

describe("the field with a mistake", () => {
  it.each([
    ["a new rate without a percent", { name: "Standard" }],
    ["a saved rate with a percent", { ...RATE, id: ID }],
  ])("is the percent for %s", (_name, input) => {
    expect(saveTaxRateSchema.safeParse(input).error?.issues).toMatchObject([
      { code: "custom", path: ["percent"] },
    ]);
  });

  it("is the empty name of each variant next to another one", () => {
    const input = {
      ...PRODUCT,
      variants: [
        { code: "A1", name: "" },
        { code: "A2", name: "20 m" },
        { code: "A3", name: " " },
      ],
    };

    for (const { error } of [
      createProductSchema.safeParse(input),
      updateProductSchema.safeParse({ ...input, id: ID, version: VERSION }),
    ]) {
      expect(error?.issues).toMatchObject([
        { code: "custom", path: ["variants", 0, "name"] },
        { code: "custom", path: ["variants", 2, "name"] },
      ]);
    }
  });
});

describe("a product", () => {
  it("is cleaned, and an empty text becomes nothing", () => {
    expect(
      createProductSchema.parse({
        ...PRODUCT,
        name: " Cable ",
        description: "  ",
        variants: [{ code: " A1 ", name: " " }],
      }),
    ).toEqual({
      name: "Cable",
      description: null,
      unitId: ID,
      taxRateId: ID,
      variants: [{ code: "A1", name: null }],
    });
  });

  it.each([
    { name: "a".repeat(200) },
    { description: "a".repeat(5000) },
    { variants: [{ code: "a".repeat(60), name: "a".repeat(100) }] },
    { variants: variants(100) },
  ])("can have the longest values (%#)", (fields) => {
    const input = { ...PRODUCT, ...fields };

    expect(createProductSchema.safeParse(input).success).toBe(true);
    expect(
      updateProductSchema.safeParse({ ...input, id: ID, version: VERSION })
        .success,
    ).toBe(true);
  });

  it.each([
    { name: "" },
    { name: "a".repeat(201) },
    { description: "a".repeat(5001) },
    { description: undefined },
    { unitId: "pcs" },
    { taxRateId: null },
    { variants: [] },
    { variants: variants(101) },
    { variants: variants(2, "") },
    { variants: [{ code: " ", name: "" }] },
    { variants: [{ code: "a".repeat(61), name: "" }] },
    { variants: [{ code: "A1", name: "a".repeat(101) }] },
    { variants: [{ code: "A\u00001", name: "" }] },
  ])("cannot have wrong values (%#)", (fields) => {
    const input = { ...PRODUCT, ...fields };

    expect(createProductSchema.safeParse(input).success).toBe(false);
    expect(
      updateProductSchema.safeParse({ ...input, id: ID, version: VERSION })
        .success,
    ).toBe(false);
  });
});

describe("the settings", () => {
  it.each([
    [{}, true],
    [{ defaultMinMarginPercent: "" }, true],
    [{ defaultMinMarginPercent: "99.99" }, true],
    [{ defaultMinMarginPercent: "100" }, false],
    [{ defaultMinMarginPercent: "12.345" }, false],
    [{ currency: "XQQ" }, false],
    [{ version: undefined }, false],
    [{ defaultUnitId: "" }, false],
  ])("with %j are accepted: %s", (fields, accepted) => {
    expect(
      updateSettingsSchema.safeParse({ ...SETTINGS, ...fields }).success,
    ).toBe(accepted);
  });

  it("tell a margin that was left out from an emptied one", () => {
    expect(updateSettingsSchema.parse(SETTINGS)).not.toHaveProperty(
      "defaultMinMarginPercent",
    );
    expect(
      updateSettingsSchema.parse({ ...SETTINGS, defaultMinMarginPercent: "" }),
    ).toMatchObject({ defaultMinMarginPercent: null });
  });
});
