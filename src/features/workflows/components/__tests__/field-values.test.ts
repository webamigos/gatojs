import { describe, expect, it } from "vitest";
import type { TransitionFieldView } from "../../contracts/status-view.types";
import { sentValues } from "../field-values";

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
