import { describe, expect, it } from "vitest";
import { assertQuantity } from "../quantity";

describe("a quantity", () => {
  it.each([
    ["1", 0],
    ["0", 0],
    ["1.0", 0],
    ["999999999", 0],
    ["1.5", 1],
    ["1.50", 1],
    ["1.500", 1],
    ["1.25", 2],
    ["9.999", 3],
    ["12", 3],
  ])("of %s fits a unit with %i decimal places", (quantity, digits) => {
    expect(() => assertQuantity(quantity, digits)).not.toThrow();
  });

  it.each([
    ["1.5", 0],
    ["0.1", 0],
    ["1.25", 1],
    ["1.55", 1],
    ["1.050", 1],
    ["1.001", 2],
    ["1.0001", 3],
    ["-1", 0],
    ["1000000000", 0],
    ["", 0],
    ["abc", 3],
    ["1,5", 1],
    ["1e3", 0],
    [" 1", 0],
  ])("of %j does not fit one with %i", (quantity, digits) => {
    expect(() => assertQuantity(quantity, digits)).toThrow(
      expect.objectContaining({
        name: "DomainError",
        code: "catalog.invalid-quantity",
      }),
    );
  });
});
