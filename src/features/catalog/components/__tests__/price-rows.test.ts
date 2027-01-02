import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { PriceStep } from "../../contracts/price.types";
import { areStepsChanged, rowProblems, rowsOf, stepsOf } from "../price-rows";

const savedSteps = fc.uniqueArray(
  fc.record({
    minQuantity: fc.nat({ max: 999_999_999 }).map(String),
    unitPrice: fc.nat().map(String),
  }),
  { selector: ({ minQuantity }) => minQuantity, maxLength: 10 },
) satisfies fc.Arbitrary<PriceStep[]>;

describe("the rows of the prices of a product", () => {
  test.prop([savedSteps])(
    "give back the saved steps, without a change and without a problem",
    (steps) => {
      const rows = rowsOf(steps);

      expect(stepsOf(rows)).toEqual(steps);
      expect(areStepsChanged(steps, rows)).toBe(false);
      for (const problem of rowProblems(rows, 0)) {
        expect(problem).toEqual({});
      }
    },
  );

  test.prop([savedSteps, fc.nat()])(
    "are changed when any price is another one",
    (steps, position) => {
      fc.pre(steps.length > 0);
      const rows = rowsOf(steps).map((row, index) =>
        index === position % steps.length
          ? { ...row, unitPrice: `${row.unitPrice}1` }
          : row,
      );

      expect(areStepsChanged(steps, rows)).toBe(true);
    },
  );

  it("have no problem when the only price is left empty, whatever the quantity", () => {
    expect(
      rowProblems([{ key: 0, minQuantity: "many", unitPrice: "" }], 0),
    ).toEqual([]);
  });
});
