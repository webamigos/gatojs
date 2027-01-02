import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readQuoteListFilters } from "../contracts/quote-list.schemas";
import {
  createQuoteSchema,
  previewTotalsSchema,
  updateDraftSchema,
} from "../contracts/quote.schemas";
import { updateSettingsSchema } from "../contracts/settings.schemas";

const ID = "0190a000-0000-7000-8000-0000000000aa";

const catalogItem = {
  variantId: ID,
  quantity: "2.50",
  discountPercent: "10.0",
};
const typedItem = {
  variantId: null,
  code: "",
  name: " Delivery ",
  description: "",
  unitName: " pcs ",
  quantity: "1",
  unitPrice: "20.00",
  discountPercent: "0",
  taxRateId: ID,
};
const quote = {
  companyId: ID,
  personId: null,
  ownerId: null,
  currency: "PLN",
  validUntil: "2027-03-31",
  introduction: " Hello ",
  terms: "",
  internalNote: null,
  items: [catalogItem, typedItem],
};
const settings = {
  version: null,
  approvalsOn: true,
  maxDiscountPercent: "10.50",
  validForDays: 30,
  linkDaysAfterEnd: 90,
  consentText: { en: " I accept ", pl: "" },
};

function accepts(fields: object): boolean {
  return createQuoteSchema.safeParse({ ...quote, ...fields }).success;
}

function acceptsItem(fields: object, base: object = catalogItem): boolean {
  return accepts({ items: [{ ...base, ...fields }] });
}

describe("a quote from a form", () => {
  it("has trimmed texts, empty ones as null and short decimals", () => {
    expect(createQuoteSchema.parse(quote)).toEqual({
      ...quote,
      introduction: "Hello",
      terms: null,
      items: [
        { variantId: ID, quantity: "2.5", discountPercent: "10" },
        {
          ...typedItem,
          code: null,
          name: "Delivery",
          description: null,
          unitName: "pcs",
          unitPrice: "20",
        },
      ],
    });
  });

  it.each([
    [1, true],
    [200, true],
    [0, false],
    [201, false],
  ])("with %i items is accepted: %s", (length, accepted) => {
    const items = Array.from({ length }, () => catalogItem);

    expect(accepts({ items })).toBe(accepted);
    expect(
      previewTotalsSchema.safeParse({ companyId: ID, currency: "PLN", items })
        .success,
    ).toBe(accepted);
  });

  it.each([
    { net: "1" },
    { gross: "1" },
    { totals: { gross: "1" } },
    { number: "Q/1/2027" },
    { organizationId: ID },
    { status: "approved" },
    { companyId: null },
    { companyId: "Northwind" },
    { personId: "" },
    { ownerId: undefined },
    { currency: "pln" },
    { currency: "ABC" },
    { validUntil: "31.03.2027" },
    { validUntil: "2027-02-29" },
    { introduction: "a".repeat(5001) },
    { terms: "a".repeat(5001) },
    { internalNote: "a".repeat(5001) },
    { terms: "a\u0000b" },
  ])("is refused with %o", (fields) => {
    expect(accepts(fields)).toBe(false);
  });

  it("can have texts of 5000 characters", () => {
    const longest = "a".repeat(5000);

    expect(
      accepts({ introduction: longest, terms: longest, internalNote: longest }),
    ).toBe(true);
  });

  it.each([
    ["quantity", "0.001", true],
    ["quantity", "999999999.999", true],
    ["quantity", "0", false],
    ["quantity", "0.0001", false],
    ["quantity", "-1", false],
    ["quantity", "1000000000", false],
    ["quantity", "1e3", false],
    ["quantity", "1,5", false],
    ["quantity", 1, false],
    ["discountPercent", "0", true],
    ["discountPercent", "100", true],
    ["discountPercent", "100.00", true],
    ["discountPercent", "100.01", false],
    ["discountPercent", "-0.01", false],
    ["discountPercent", "0.001", false],
    ["unitPrice", "0", true],
    ["unitPrice", "500000000000000", true],
    ["unitPrice", "0.0001", true],
    ["unitPrice", "-1", false],
    ["unitPrice", "0.00001", false],
    ["unitPrice", "1000000000000000", false],
  ])(
    "with %s %j in both kinds of items is accepted: %s",
    (field, value, ok) => {
      expect(acceptsItem({ [field]: value })).toBe(ok);
      expect(acceptsItem({ [field]: value }, typedItem)).toBe(ok);
    },
  );

  it.each([
    { net: "1" },
    { listPrice: "1" },
    { name: "Mine" },
    { taxRateId: ID },
    { taxPercent: "0" },
    { variantId: "X1" },
  ])("is refused when an item of the catalog has %o", (fields) => {
    expect(acceptsItem(fields)).toBe(false);
  });

  it.each([
    { net: "1" },
    { taxPercent: "0" },
    { listPrice: "1" },
    { name: " " },
    { name: "a".repeat(301) },
    { code: "a".repeat(101) },
    { unitName: "" },
    { unitName: "a".repeat(101) },
    { description: "a".repeat(2001) },
    { taxRateId: null },
    { unitPrice: undefined },
  ])("is refused when an item typed by hand has %o", (fields) => {
    expect(acceptsItem(fields, typedItem)).toBe(false);
  });
});

describe("a schema of quotes", () => {
  it.each([
    ["a new quote", createQuoteSchema, quote],
    [
      "a draft",
      updateDraftSchema,
      { ...quote, versionId: ID, version: "2027-03-01T09:00:00.000Z" },
    ],
    [
      "a preview",
      previewTotalsSchema,
      { companyId: null, currency: "PLN", items: quote.items },
    ],
    ["the settings", updateSettingsSchema, settings],
  ])("of %s accepts its own output", (_name, schema, input) => {
    const once = schema.parse(input);

    expect(schema.parse(once)).toEqual(once);
  });

  test.prop([
    fc.string({ maxLength: 60 }),
    fc.integer({ min: 1, max: 999_999_999 }),
    fc.integer({ min: 0, max: 10_000 }),
  ])(
    "accepts its own output for any text and number",
    (text, quantity, discount) => {
      const parsed = createQuoteSchema.safeParse({
        ...quote,
        introduction: text,
        items: [
          {
            variantId: ID,
            quantity: (quantity / 1000).toFixed(3),
            discountPercent: (discount / 100).toFixed(2),
          },
        ],
      });

      expect(parsed.success).toBe(!text.trim().includes("\u0000"));
      if (parsed.success) {
        expect(createQuoteSchema.parse(parsed.data)).toEqual(parsed.data);
      }
    },
  );

  it.each([
    { version: undefined },
    { version: null },
    { version: "2027-03-01" },
    { versionId: "1" },
    { number: "Q/9/2027" },
  ])("of a draft refuses %o", (fields) => {
    expect(
      updateDraftSchema.safeParse({
        ...quote,
        versionId: ID,
        version: "2027-03-01T09:00:00.000Z",
        ...fields,
      }).success,
    ).toBe(false);
  });
});

describe("the settings from a form", () => {
  it("keep a text for a language, and an empty one is null", () => {
    expect(updateSettingsSchema.parse(settings)).toEqual({
      ...settings,
      maxDiscountPercent: "10.5",
      consentText: { en: "I accept", pl: null },
    });
  });

  it.each([
    { validForDays: 1 },
    { validForDays: 365 },
    { linkDaysAfterEnd: 0 },
    { linkDaysAfterEnd: 3650 },
    { maxDiscountPercent: "0" },
    { maxDiscountPercent: "100" },
    { consentText: {} },
    { consentText: { en: "a".repeat(2000) } },
  ])("can have %o", (fields) => {
    expect(
      updateSettingsSchema.safeParse({ ...settings, ...fields }).success,
    ).toBe(true);
  });

  it.each([
    { validForDays: 0 },
    { validForDays: 366 },
    { validForDays: 1.5 },
    { validForDays: "30" },
    { linkDaysAfterEnd: -1 },
    { linkDaysAfterEnd: 3651 },
    { maxDiscountPercent: "100.01" },
    { maxDiscountPercent: "-1" },
    { maxDiscountPercent: 10 },
    { approvalsOn: "true" },
    { version: undefined },
    { version: "yesterday" },
    { consentText: { xx: "text" } },
    { consentText: { en: "a".repeat(2001) } },
    { organizationId: ID },
  ])("cannot have %o", (fields) => {
    expect(
      updateSettingsSchema.safeParse({ ...settings, ...fields }).success,
    ).toBe(false);
  });
});

describe("the filters of the list", () => {
  const NONE = {
    page: 1,
    pageSize: 50,
    sortBy: "createdAt",
    sortDir: "desc",
    search: undefined,
    archived: false,
    status: undefined,
    ownerId: undefined,
    companyId: undefined,
    endsSoon: false,
  };

  it("are read from the address", () => {
    expect(
      readQuoteListFilters({
        page: "2",
        pageSize: "25",
        sortBy: "validUntil",
        search: " Q/1 ",
        archived: "true",
        status: "pending_approval",
        ownerId: ID,
        companyId: ID,
        endsSoon: "true",
      }),
    ).toEqual({
      page: 2,
      pageSize: 25,
      sortBy: "validUntil",
      sortDir: "asc",
      search: "Q/1",
      archived: true,
      status: "pending_approval",
      ownerId: ID,
      companyId: ID,
      endsSoon: true,
    });
  });

  it.each([
    undefined,
    null,
    "draft",
    { status: "open", ownerId: "me", companyId: ["a"], endsSoon: "1" },
    { status: ["draft"], sortBy: "gross", page: "0", archived: "yes" },
  ])("fall back to the whole list for %j", (input) => {
    expect(readQuoteListFilters(input)).toEqual(NONE);
  });
});
