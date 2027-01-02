import { describe, expect, it } from "vitest";
import { newQuoteValues } from "../components/quote-form-values";

const CHOICES = {
  today: "2027-03-01",
  validUntil: "2027-03-31",
  ownerId: "user-marek",
  currency: "PLN",
  taxRateId: "rate-standard",
  taxRates: [{ value: "rate-standard", label: "Standard" }],
};

const EMPTY = {
  buyerKind: "company",
  companyId: null,
  personId: null,
  ownerId: "user-marek",
  currency: "PLN",
  validUntil: "2027-03-31",
  introduction: "",
  terms: "",
  internalNote: "",
  items: [
    {
      kind: "catalog",
      variantId: null,
      variantName: "",
      code: "",
      name: "",
      description: "",
      unitName: "",
      quantity: "1",
      unitPrice: "",
      discountPercent: "0",
      taxRateId: null,
    },
  ],
};

const NORTHWIND = { id: "company-1", name: "Northwind" };
const ANNA = { id: "person-1", name: "Anna Nowak" };

describe("the values of a new quote", () => {
  it("without a customer are an empty form for a company", () => {
    expect(newQuoteValues(CHOICES)).toEqual(EMPTY);
    expect(newQuoteValues(CHOICES, null)).toEqual(EMPTY);
  });

  it("have the company and the person", () => {
    expect(
      newQuoteValues(CHOICES, { company: NORTHWIND, person: ANNA }),
    ).toEqual({ ...EMPTY, companyId: "company-1", personId: "person-1" });
  });

  it("have a company without a person", () => {
    expect(
      newQuoteValues(CHOICES, { company: NORTHWIND, person: null }),
    ).toEqual({ ...EMPTY, companyId: "company-1" });
  });

  it("are for a private person when there is no company", () => {
    expect(newQuoteValues(CHOICES, { company: null, person: ANNA })).toEqual({
      ...EMPTY,
      buyerKind: "person",
      personId: "person-1",
    });
  });
});
