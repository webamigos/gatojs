import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readQuoteListFilters } from "../contracts/quote-list.schemas";
import {
  createQuoteSchema,
  previewTotalsSchema,
  updateDraftSchema,
} from "../contracts/quote.schemas";

const COMPANY = "0190a000-0000-7000-8000-0000000000aa";
const PERSON = "0190a000-0000-7000-8000-0000000000bb";

const items = [{ variantId: COMPANY, quantity: "2", discountPercent: "10" }];
const quote = {
  companyId: null,
  personId: PERSON,
  ownerId: null,
  currency: "PLN",
  validUntil: "2027-03-31",
  introduction: null,
  terms: null,
  internalNote: null,
  items,
};
const draft = {
  ...quote,
  versionId: COMPANY,
  version: "2027-03-01T09:00:00.000Z",
};

describe.each([
  ["a new quote", createQuoteSchema, quote],
  ["a changed draft", updateDraftSchema, draft],
])("the customer of %s", (_name, schema, input) => {
  const accepts = (fields: object) =>
    schema.safeParse({ ...input, ...fields }).success;

  it("can be a private person, a company, or a company with a recipient", () => {
    expect(schema.parse(input)).toMatchObject({
      companyId: null,
      personId: PERSON,
    });
    expect(accepts({ companyId: COMPANY, personId: null })).toBe(true);
    expect(accepts({ companyId: COMPANY, personId: PERSON })).toBe(true);
  });

  it.each([
    { personId: null },
    { personId: undefined },
    { personId: "" },
    { personId: "Anna Nowak" },
    { companyId: undefined },
    { companyId: "" },
    { buyerKind: "person" },
    { kind: "person" },
  ])("is refused with %o", (fields) => {
    expect(accepts(fields)).toBe(false);
  });
});

describe("the preview of a quote", () => {
  const preview = { companyId: null, currency: "PLN", items };

  it("needs no customer", () => {
    expect(previewTotalsSchema.parse(preview)).toMatchObject({
      companyId: null,
    });
  });

  it("does not take a person", () => {
    expect(
      previewTotalsSchema.safeParse({ ...preview, personId: PERSON }).success,
    ).toBe(false);
  });
});

describe("the filter of customers", () => {
  it.each(["company", "person"])("is read from the address: %s", (buyer) => {
    expect(readQuoteListFilters({ buyer })).toMatchObject({ buyer });
  });

  it.each([
    undefined,
    null,
    "",
    "x",
    "Person",
    " person",
    "person,company",
    ["person"],
    { kind: "person" },
  ])("is not set for %j", (buyer) => {
    expect(readQuoteListFilters({ buyer }).buyer).toBeUndefined();
  });

  test.prop([
    fc.anything().filter((value) => value !== "company" && value !== "person"),
  ])("is not set for any other value", (buyer) => {
    expect(readQuoteListFilters({ buyer }).buyer).toBeUndefined();
  });
});
