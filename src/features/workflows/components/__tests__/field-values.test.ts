import { describe, expect, it } from "vitest";
import type { TransitionFieldView } from "../../contracts/status-view.types";
import { fieldProblem, sentValues } from "../field-values";

const FEE: TransitionFieldView = {
  name: "fee",
  label: "Fee",
  kind: "number",
  required: true,
};

describe("a number on a page whose language has its own digits", () => {
  it("is read with the separator that goes with the digits 0 to 9", () => {
    expect(sentValues([FEE], ["1.234"], "ar-EG")).toStrictEqual({ fee: 1.234 });
  });
});

describe("the problem of an entered date", () => {
  const paidOn = (required: boolean): TransitionFieldView => ({
    name: "paidOn",
    label: "Payment date",
    kind: "date",
    required,
  });

  it.each([
    ["2027-02-30", "day-invalid"],
    ["3/5/27", "day-invalid"],
    ["zzzz", "day-invalid"],
    ["2027", "day-invalid"],
    ["0099-12-31", "day-invalid"],
    ["0100-01-01", "field-invalid"],
    ["0999-12-31", "field-invalid"],
    ["1000-01-01", undefined],
    ["2027-03-05", undefined],
    ["", undefined],
  ])("for %j is %s", (entered, problem) => {
    expect(fieldProblem(paidOn(false), entered, "en")).toBe(problem);
    expect(fieldProblem(paidOn(true), entered || "2027-03-05", "en")).toBe(
      problem,
    );
  });

  it.each(["", "  "])("that is required and has only %j is missing", (text) => {
    expect(fieldProblem(paidOn(true), text, "en")).toBe("field-required");
  });
});
