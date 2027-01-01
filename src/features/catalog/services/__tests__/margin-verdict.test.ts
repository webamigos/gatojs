import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { marginVerdict } from "../margin-verdicts";

const verdict = (
  cost: string,
  minimum: string,
  net: string,
  quantity = "1",
): string => marginVerdict({ cost, minimum, net, quantity });

describe("the verdict about a margin", () => {
  it.each([
    ["80", "20", "100", "1", "ok"],
    ["80", "20", "99.99", "1", "below-minimum"],
    ["80", "20", "100", "2", "below-minimum"],
    ["80", "20", "200", "2", "ok"],
    ["80", "20", "199.99", "2", "below-minimum"],
    ["80", "0", "80", "1", "ok"],
    ["80", "0", "79.99", "1", "below-minimum"],
    ["80", "99.99", "800000", "1", "ok"],
    ["80", "99.99", "799999.99", "1", "below-minimum"],
  ])(
    "for cost %s, minimum %s, net %s and quantity %s is %s",
    (cost, minimum, net, quantity, expected) => {
      expect(verdict(cost, minimum, net, quantity)).toBe(expected);
    },
  );

  it.each([
    ["80", "20", "below-minimum"],
    ["80", "0", "below-minimum"],
    ["0.0001", "0", "below-minimum"],
    ["0", "20", "below-minimum"],
    ["0", "0.01", "below-minimum"],
    ["0", "0", "ok"],
    ["0.0000", "0.00", "ok"],
  ])(
    "for an item that is given away with cost %s and minimum %s is %s",
    (cost, minimum, expected) => {
      expect(verdict(cost, minimum, "0")).toBe(expected);
      expect(verdict(cost, minimum, "0.00", "3")).toBe(expected);
    },
  );

  it.each([
    ["12.3456", "0", "30.864", "2.5", "ok"],
    ["12.3456", "0", "30.8639", "2.5", "below-minimum"],
    ["0.0001", "0", "0.0000001", "0.001", "ok"],
    ["0.1", "20", "0.375", "3", "ok"],
    ["0.1", "20", "0.3749", "3", "below-minimum"],
    ["2.0001", "33.33", "3", "1", "ok"],
    ["2.0002", "33.33", "3", "1", "below-minimum"],
  ])(
    "does not round cost %s, minimum %s, net %s and quantity %s: %s",
    (cost, minimum, net, quantity, expected) => {
      expect(verdict(cost, minimum, net, quantity)).toBe(expected);
    },
  );

  it.each([
    ["999999999999999.9999", "0", "999999999999999.9999", "1", "ok"],
    ["999999999999999.9999", "0", "999999999999999.9998", "1", "below-minimum"],
    ["800000000000000.0001", "20", "1000000000000000", "1", "below-minimum"],
    ["800000000000000", "20", "1000000000000000", "1", "ok"],
  ])(
    "is exact for the large cost %s, minimum %s and net %s",
    (cost, minimum, net, quantity, expected) => {
      expect(verdict(cost, minimum, net, quantity)).toBe(expected);
    },
  );

  const whole = (max: number) => fc.integer({ min: 1, max });

  test.prop([whole(1_000_000), fc.integer({ min: 0, max: 99 }), whole(1000)])(
    "is ok on the limit and not for a cost that is the smallest step higher",
    (hundreds, minimum, quantity) => {
      const cost = String(hundreds * (100 - minimum));
      const net = String(hundreds * 100 * quantity);

      expect(verdict(cost, String(minimum), net, String(quantity))).toBe("ok");
      expect(
        verdict(`${cost}.0001`, String(minimum), net, String(quantity)),
      ).toBe("below-minimum");
    },
  );

  test.prop([
    whole(1_000_000),
    fc.integer({ min: 0, max: 99 }),
    whole(1_000_000),
  ])(
    "does not change when the quantity and the net are both ten times larger",
    (cost, minimum, net) => {
      expect(verdict(String(cost), String(minimum), `${net}0`, "10")).toBe(
        verdict(String(cost), String(minimum), String(net), "1"),
      );
    },
  );
});
