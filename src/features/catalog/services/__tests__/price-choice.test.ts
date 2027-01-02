import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { compareLists, reachedStep } from "../price-choice";

const MADE_FIRST = new Date("2027-01-01T08:00:00.000Z");
const MADE_LATER = new Date("2027-01-02T08:00:00.000Z");
const MARCH = new Date("2027-03-01T00:00:00.000Z");
const APRIL = new Date("2027-04-01T00:00:00.000Z");

const LIST = {
  id: "0190a000-0000-7000-8000-000000000001",
  isForGroup: false,
  validFrom: MARCH,
  createdAt: MADE_FIRST,
};

const anyList = fc.record({
  id: fc.uuid(),
  isForGroup: fc.boolean(),
  validFrom: fc.constantFrom(null, MARCH, APRIL),
  createdAt: fc.constantFrom(MADE_FIRST, MADE_LATER),
});

describe("the order of price lists", () => {
  it.each([
    [
      "a list of the group, also when it is older in every way",
      { isForGroup: true, validFrom: null, createdAt: MADE_FIRST },
      { isForGroup: false, validFrom: APRIL, createdAt: MADE_LATER },
    ],
    [
      "the one that began later, also when it was made first",
      { validFrom: APRIL, createdAt: MADE_FIRST },
      { validFrom: MARCH, createdAt: MADE_LATER },
    ],
    [
      "the one with a first day before one without it",
      { validFrom: MARCH, createdAt: MADE_FIRST },
      { validFrom: null, createdAt: MADE_LATER },
    ],
    [
      "a first day before 1970 before one without a first day",
      { validFrom: new Date("1960-01-01"), createdAt: MADE_FIRST },
      { validFrom: null, createdAt: MADE_LATER },
    ],
    [
      "the one made later when both began on the same day",
      { validFrom: new Date("2027-03-01"), createdAt: MADE_LATER },
      { validFrom: new Date("2027-03-01"), createdAt: MADE_FIRST },
    ],
    [
      "the one made later when both have no first day",
      { validFrom: null, createdAt: MADE_LATER },
      { validFrom: null, createdAt: MADE_FIRST },
    ],
    [
      "the one of the group that began later",
      { isForGroup: true, validFrom: APRIL },
      { isForGroup: true, validFrom: MARCH, createdAt: MADE_LATER },
    ],
  ])("puts first %s", (_name, winner, loser) => {
    const first = { ...LIST, ...winner };
    const second = { ...LIST, ...loser };

    expect(compareLists(first, second)).toBeLessThan(0);
    expect(compareLists(second, first)).toBeGreaterThan(0);
  });

  test.prop([anyList, anyList])(
    "does not depend on which of two lists is asked about first",
    (a, b) => {
      fc.pre(a.id !== b.id);

      expect([a, b].toSorted(compareLists)).toEqual(
        [b, a].toSorted(compareLists),
      );
    },
  );
});

describe("the step that a quantity reaches", () => {
  const steps = [
    { minQuantity: "10", unitPrice: "15" },
    { minQuantity: "100", unitPrice: "13.5" },
    { minQuantity: "9", unitPrice: "16" },
    { minQuantity: "0.5", unitPrice: "20" },
  ];

  it.each([
    ["0.5", "20"],
    ["8.999", "20"],
    ["9", "16"],
    ["9.999", "16"],
    ["10", "15"],
    ["10.0", "15"],
    ["99.999", "15"],
    ["100", "13.5"],
    ["100000000", "13.5"],
  ])("for %s has the price %s", (quantity, unitPrice) => {
    expect(reachedStep(steps, quantity)).toMatchObject({ unitPrice });
    expect(reachedStep(steps.toReversed(), quantity)).toMatchObject({
      unitPrice,
    });
  });

  it.each(["0", "0.499"])("is none for %s", (quantity) => {
    expect(reachedStep(steps, quantity)).toBeNull();
  });

  it("is none without steps, and zero reaches a step from zero", () => {
    expect(reachedStep([], "5")).toBeNull();
    expect(
      reachedStep([{ minQuantity: "0", unitPrice: "20" }], "0"),
    ).toMatchObject({ unitPrice: "20" });
  });

  it("keeps everything that the step carries and the order of the steps", () => {
    const given = [
      { minQuantity: "1", unitPrice: "2", list: "a" },
      { minQuantity: "3", unitPrice: "1", list: "b" },
    ];

    expect(reachedStep(given, "4")).toEqual({
      minQuantity: "3",
      unitPrice: "1",
      list: "b",
    });
    expect(given.map(({ list }) => list)).toEqual(["a", "b"]);
  });
});
