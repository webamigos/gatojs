import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  MAX_PRICES_AT_ONCE,
  previewPriceSchema,
  quantitySchema,
  savePriceListSchema,
  setPricesSchema,
  unitPriceSchema,
} from "../price.schemas";

const ID = "0190a000-0000-7000-8000-0000000000c1";
const OTHER_ID = "0190a000-0000-7000-8000-0000000000c2";
const VERSION = "2027-03-01T10:00:00.000Z";

const LIST = {
  name: "Spring",
  currency: "PLN",
  forEveryone: true,
  groupIds: [] as string[],
  validFrom: null,
  validTo: null,
};
const STEP = { minQuantity: "0", unitPrice: "20" };
const PRICES = {
  priceListId: ID,
  version: VERSION,
  variants: [{ variantId: ID, steps: [STEP] }],
};
const QUESTION = {
  companyId: null,
  currency: "PLN",
  day: "2027-03-15",
  variantId: ID,
  quantity: "1",
};

function ids(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `0190a000-0000-7000-8000-${String(index).padStart(12, "0")}`,
  );
}

function steps(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    minQuantity: String(index),
    unitPrice: "1",
  }));
}

describe("a quantity in a form", () => {
  it.each([
    ["0", "0"],
    ["1.500", "1.5"],
    ["0.001", "0.001"],
    ["999999999.999", "999999999.999"],
    ["007", "7"],
  ])("%s is read as %s", (typed, quantity) => {
    expect(quantitySchema.parse(typed)).toBe(quantity);
  });

  it.each(["", "-1", "-0.001", "0.0001", "1000000000", "1,5", "1e2", 1, null])(
    "cannot be %j",
    (typed) => {
      expect(quantitySchema.safeParse(typed).success).toBe(false);
    },
  );
});

describe("a price in a form", () => {
  it.each([
    ["0", "0"],
    ["20.00", "20"],
    ["13.5000", "13.5"],
    ["0.0001", "0.0001"],
    ["999999999999999.9999", "999999999999999.9999"],
  ])("%s is read as %s", (typed, price) => {
    expect(unitPriceSchema.parse(typed)).toBe(price);
  });

  it.each([
    "",
    "-1",
    "-0.0001",
    "0.00001",
    "1000000000000000",
    "1,5",
    "NaN",
    20,
    null,
  ])("cannot be %j", (typed) => {
    expect(unitPriceSchema.safeParse(typed).success).toBe(false);
  });
});

describe("a price list in a form", () => {
  it("is cleaned", () => {
    expect(
      savePriceListSchema.parse({
        ...LIST,
        name: "  Spring ",
        groupIds: ["0190A000-0000-7000-8000-0000000000C1"],
        validFrom: "2027-03-01",
        validTo: "2027-03-31",
      }),
    ).toEqual({
      name: "Spring",
      currency: "PLN",
      forEveryone: true,
      groupIds: [ID],
      validFrom: "2027-03-01",
      validTo: "2027-03-31",
    });
  });

  it.each([
    {},
    { name: "a".repeat(100) },
    { forEveryone: false },
    { groupIds: ids(100) },
    { validFrom: "2028-02-29" },
    { validTo: "2027-03-31" },
    { id: ID, version: VERSION },
  ])("can have right values (%#)", (fields) => {
    expect(savePriceListSchema.safeParse({ ...LIST, ...fields }).success).toBe(
      true,
    );
  });

  it.each([
    { name: " " },
    { name: "a".repeat(101) },
    { name: "a\u0000b" },
    { currency: "pln" },
    { currency: "XQQ" },
    { currency: undefined },
    { forEveryone: undefined },
    { forEveryone: "true" },
    { groupIds: undefined },
    { groupIds: ids(101) },
    { groupIds: ["wholesale"] },
    { groupIds: [ID, OTHER_ID, ID] },
    { groupIds: [ID, "0190A000-0000-7000-8000-0000000000C1"] },
    { validFrom: undefined },
    { validFrom: "" },
    { validFrom: "2027-02-29" },
    { validTo: "31.03.2027" },
    { validTo: "2027-03-31T00:00:00.000Z" },
    { id: ID },
    { version: VERSION },
    { id: "list", version: VERSION },
    { id: ID, version: "2027-03-01" },
  ])("cannot have wrong values (%#)", (fields) => {
    expect(savePriceListSchema.safeParse({ ...LIST, ...fields }).success).toBe(
      false,
    );
  });
});

describe("the prices of a form", () => {
  it("are at most 500 at once", () => {
    expect(MAX_PRICES_AT_ONCE).toBe(500);
  });

  it("are cleaned, and a variant can be left without prices", () => {
    expect(
      setPricesSchema.parse({
        ...PRICES,
        variants: [
          {
            variantId: "0190A000-0000-7000-8000-0000000000C1",
            steps: [{ minQuantity: "1.0", unitPrice: "20.00" }],
          },
          { variantId: OTHER_ID, steps: [] },
        ],
      }),
    ).toEqual({
      priceListId: ID,
      version: VERSION,
      variants: [
        { variantId: ID, steps: [{ minQuantity: "1", unitPrice: "20" }] },
        { variantId: OTHER_ID, steps: [] },
      ],
    });
  });

  it.each([
    [[{ variantId: ID, steps: steps(500) }], true],
    [[{ variantId: ID, steps: steps(501) }], false],
    [
      [
        { variantId: ID, steps: steps(250) },
        { variantId: OTHER_ID, steps: steps(250) },
      ],
      true,
    ],
    [
      [
        { variantId: ID, steps: steps(250) },
        { variantId: OTHER_ID, steps: steps(251) },
      ],
      false,
    ],
    [ids(500).map((variantId) => ({ variantId, steps: [] })), true],
    [ids(501).map((variantId) => ({ variantId, steps: [] })), false],
  ])("have a limit together (%#)", (variants, accepted) => {
    expect(setPricesSchema.safeParse({ ...PRICES, variants }).success).toBe(
      accepted,
    );
  });

  it.each([
    { priceListId: "list" },
    { version: undefined },
    { version: null },
    { variants: [] },
    { variants: undefined },
    { variants: [{ variantId: "A1", steps: [STEP] }] },
    { variants: [{ variantId: ID }] },
    {
      variants: [
        { variantId: ID, steps: [STEP] },
        { variantId: OTHER_ID, steps: [] },
        { variantId: ID, steps: [] },
      ],
    },
    { variants: [{ variantId: ID, steps: [{ ...STEP, unitPrice: "-1" }] }] },
    { variants: [{ variantId: ID, steps: [{ ...STEP, unitPrice: "" }] }] },
    { variants: [{ variantId: ID, steps: [{ ...STEP, minQuantity: "-1" }] }] },
    { variants: [{ variantId: ID, steps: [{ ...STEP, unitPrice: 20 }] }] },
  ])("cannot be wrong (%#)", (fields) => {
    expect(setPricesSchema.safeParse({ ...PRICES, ...fields }).success).toBe(
      false,
    );
  });
});

describe("a question about a price", () => {
  it("is cleaned", () => {
    expect(
      previewPriceSchema.parse({
        ...QUESTION,
        companyId: "0190A000-0000-7000-8000-0000000000C2",
        quantity: "1.50",
      }),
    ).toEqual({
      companyId: OTHER_ID,
      currency: "PLN",
      day: "2027-03-15",
      variantId: ID,
      quantity: "1.5",
    });
  });

  it.each([
    { companyId: undefined },
    { companyId: "" },
    { companyId: "acme" },
    { currency: "XQQ" },
    { day: "2027-02-29" },
    { day: null },
    { variantId: "A1" },
    { variantId: null },
    { quantity: "-1" },
    { quantity: "" },
    { quantity: undefined },
  ])("cannot be wrong (%#)", (fields) => {
    expect(
      previewPriceSchema.safeParse({ ...QUESTION, ...fields }).success,
    ).toBe(false);
  });
});

const quantityText = fc
  .tuple(fc.nat({ max: 999_999_999 }), fc.nat({ max: 999 }))
  .map(([whole, part]) => `${whole}.${String(part).padStart(3, "0")}`);
const priceText = fc
  .tuple(fc.nat({ max: 999_999_999 }), fc.nat({ max: 9999 }))
  .map(([whole, part]) => `${whole}.${String(part).padStart(4, "0")}`);
const groupIds = fc.uniqueArray(fc.uuid(), { maxLength: 5 });

describe("a form that was read once", () => {
  test.prop([fc.stringMatching(/^ ?[a-z]{1,20} ?$/), groupIds, fc.boolean()])(
    "gives the same price list when it is read again",
    (name, chosen, forEveryone) => {
      const read = savePriceListSchema.parse({
        ...LIST,
        name,
        groupIds: chosen,
        forEveryone,
        validFrom: "2027-03-01",
        id: ID,
        version: VERSION,
      });

      expect(savePriceListSchema.parse(read)).toEqual(read);
    },
  );

  test.prop([quantityText, priceText])(
    "gives the same prices and the same question",
    (quantity, unitPrice) => {
      const prices = setPricesSchema.parse({
        ...PRICES,
        variants: [
          { variantId: ID, steps: [{ minQuantity: quantity, unitPrice }] },
        ],
      });
      const question = previewPriceSchema.parse({ ...QUESTION, quantity });

      expect(setPricesSchema.parse(prices)).toEqual(prices);
      expect(previewPriceSchema.parse(question)).toEqual(question);
    },
  );
});
