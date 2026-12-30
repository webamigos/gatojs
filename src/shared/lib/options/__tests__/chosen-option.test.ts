import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { chosenOption } from "../chosen-option";
import type { SelectOption } from "../select-option";

const COUNTRIES: readonly SelectOption[] = [
  { value: "pl", label: "Poland" },
  { value: "de", label: "Germany" },
  { value: "lo", label: "Łódź" },
  { value: "pt", label: "Portugal" },
];

describe("chosenOption", () => {
  it("finds the chosen value in the list", () => {
    expect(chosenOption("de", COUNTRIES)).toEqual({
      value: "de",
      label: "Germany",
    });
  });

  it("is null without a value, also when a label was handed in", () => {
    expect(chosenOption(null, COUNTRIES)).toBeNull();
    expect(
      chosenOption(null, COUNTRIES, { value: "de", label: "Germany" }),
    ).toBeNull();
  });

  it("takes the label handed in for a value that is not in the list", () => {
    expect(
      chosenOption("zz", COUNTRIES, { value: "zz", label: "Old place" }),
    ).toEqual({ value: "zz", label: "Old place" });
  });

  it("prefers the label of the list over the label handed in", () => {
    expect(
      chosenOption("de", COUNTRIES, { value: "de", label: "Old name" }),
    ).toEqual({ value: "de", label: "Germany" });
  });

  it("shows the value itself when nothing gives it a label", () => {
    expect(chosenOption("zz", COUNTRIES)).toEqual({ value: "zz", label: "zz" });
    expect(chosenOption("zz", COUNTRIES, null)).toEqual({
      value: "zz",
      label: "zz",
    });
    expect(chosenOption("zz", [])).toEqual({ value: "zz", label: "zz" });
  });

  it("does not put the label of another value on the chosen one", () => {
    expect(
      chosenOption("zz", COUNTRIES, { value: "other", label: "Other" }),
    ).toEqual({ value: "zz", label: "zz" });
  });

  it("treats an empty text as a value, not as nothing chosen", () => {
    expect(chosenOption("", [{ value: "", label: "None" }])).toEqual({
      value: "",
      label: "None",
    });
  });

  test.prop([
    fc.string(),
    fc.array(fc.record({ value: fc.string(), label: fc.string() })),
    fc.option(fc.record({ value: fc.string(), label: fc.string() })),
  ])(
    "never swaps the chosen value for another one",
    (value, list, selected) => {
      expect(chosenOption(value, list, selected)?.value).toBe(value);
    },
  );
});
