import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { changedPriceListFields } from "../price-list-changes";
import { periodOf } from "../price-list-period";
import { priceListState } from "../price-list-state";
import { priceStep } from "../price-step";

const FIRST_OF_MARCH = new Date("2027-03-01T00:00:00.000Z");
const LAST_OF_MARCH = new Date("2027-03-31T00:00:00.000Z");

const SAVED = {
  name: "Spring",
  currency: "PLN",
  forEveryone: true,
  validFrom: FIRST_OF_MARCH,
  validTo: LAST_OF_MARCH,
  groups: [{ groupId: "group-1" }, { groupId: "group-2" }],
};
const TYPED = {
  name: "Spring",
  currency: "PLN",
  forEveryone: true,
  validFrom: "2027-03-01",
  validTo: "2027-03-31",
  groupIds: ["group-1", "group-2"],
};

describe("the days of a price list", () => {
  it("are days and not moments, and an open end is nothing", () => {
    expect(
      periodOf({ validFrom: FIRST_OF_MARCH, validTo: LAST_OF_MARCH }),
    ).toEqual({ validFrom: "2027-03-01", validTo: "2027-03-31" });
    expect(periodOf({ validFrom: FIRST_OF_MARCH, validTo: null })).toEqual({
      validFrom: "2027-03-01",
      validTo: null,
    });
    expect(periodOf({ validFrom: null, validTo: LAST_OF_MARCH })).toEqual({
      validFrom: null,
      validTo: "2027-03-31",
    });
  });

  it("are the only thing taken from a longer record", () => {
    const record = { validFrom: null, validTo: null, name: "Spring" };

    expect(periodOf(record)).toStrictEqual({ validFrom: null, validTo: null });
  });
});

describe("the state of a price list", () => {
  it.each([
    ["2027-03-01", "2027-03-31", "2027-02-28", "future"],
    ["2027-03-01", "2027-03-31", "2027-03-01", "valid"],
    ["2027-03-01", "2027-03-31", "2027-03-31", "valid"],
    ["2027-03-01", "2027-03-31", "2027-04-01", "ended"],
    ["2027-03-15", "2027-03-15", "2027-03-15", "valid"],
    [null, "2027-03-31", "2027-03-31", "valid"],
    [null, "2027-03-31", "2027-04-01", "ended"],
    ["2027-03-01", null, "2027-02-28", "future"],
    ["2027-03-01", null, "2099-01-01", "valid"],
    [null, null, "2027-03-01", "valid"],
  ])("from %s to %s is on %s %s", (validFrom, validTo, today, state) => {
    expect(priceListState({ validFrom, validTo }, today)).toBe(state);
  });
});

describe("a step of prices from the database", () => {
  it.each([
    ["0.000", "20.0000", "0", "20"],
    ["9.990", "13.5000", "9.99", "13.5"],
    ["100.000", "0.0001", "100", "0.0001"],
    [
      "999999999.999",
      "999999999999999.9999",
      "999999999.999",
      "999999999999999.9999",
    ],
  ])(
    "from %s for %s is the text %s and %s",
    (minQuantity, unitPrice, quantityText, priceText) => {
      expect(
        priceStep({
          minQuantity: new Prisma.Decimal(minQuantity),
          unitPrice: new Prisma.Decimal(unitPrice),
        }),
      ).toStrictEqual({ minQuantity: quantityText, unitPrice: priceText });
    },
  );

  it("carries nothing else of the record", () => {
    const record = {
      minQuantity: new Prisma.Decimal("1"),
      unitPrice: new Prisma.Decimal("2"),
      organizationId: "organization-1",
    };

    expect(priceStep(record)).toStrictEqual({
      minQuantity: "1",
      unitPrice: "2",
    });
  });
});

describe("the changed fields of a price list", () => {
  it("are none for the same values, also with the groups in another order", () => {
    expect(changedPriceListFields(SAVED, TYPED)).toEqual([]);
    expect(
      changedPriceListFields(SAVED, {
        ...TYPED,
        groupIds: ["group-2", "group-1"],
      }),
    ).toEqual([]);
  });

  it.each([
    ["name", { name: "spring" }],
    ["currency", { currency: "EUR" }],
    ["forEveryone", { forEveryone: false }],
    ["validFrom", { validFrom: "2027-03-02" }],
    ["validFrom", { validFrom: null }],
    ["validTo", { validTo: "2027-03-30" }],
    ["validTo", { validTo: null }],
    ["groupIds", { groupIds: ["group-1"] }],
    ["groupIds", { groupIds: [] }],
    ["groupIds", { groupIds: ["group-1", "group-3"] }],
    ["groupIds", { groupIds: ["group-1", "group-2", "group-3"] }],
  ])("have only %s for %j", (field, typed) => {
    expect(changedPriceListFields(SAVED, { ...TYPED, ...typed })).toEqual([
      field,
    ]);
  });

  it("have a day that was added", () => {
    expect(
      changedPriceListFields({ ...SAVED, validFrom: null }, TYPED),
    ).toEqual(["validFrom"]);
  });

  it("can be all of them", () => {
    expect(
      changedPriceListFields(SAVED, {
        name: "Summer",
        currency: "EUR",
        forEveryone: false,
        groupIds: [],
        validFrom: "2027-06-01",
        validTo: null,
      }).toSorted(),
    ).toEqual([
      "currency",
      "forEveryone",
      "groupIds",
      "name",
      "validFrom",
      "validTo",
    ]);
  });
});
