import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { approvalReasons } from "../services/approval-reasons";

type Items = Parameters<typeof approvalReasons>[0];
type Verdicts = Parameters<typeof approvalReasons>[1];

const LIMIT_10 = { approvalsOn: true, maxDiscountPercent: "10" };

const LISTED = { variantId: "x", listPrice: "100", discountPercent: "0" };
const UNLISTED = { ...LISTED, listPrice: null };
const TYPED = { ...UNLISTED, variantId: null };

const discounted = (discountPercent: string) => ({
  ...LISTED,
  discountPercent,
});

describe("the reasons for an approval", () => {
  it("are none for a listed product without a discount and with a good margin", () => {
    expect(approvalReasons([LISTED], ["ok"], LIMIT_10)).toEqual([]);
  });

  it.each<[string, string, string[]]>([
    ["10", "10", []],
    ["10.00", "10", []],
    ["10", "10.00", []],
    ["10.01", "10", ["discount"]],
    ["9.99", "10", []],
    ["10", "9.99", ["discount"]],
    ["2", "10", []],
    ["100", "20", ["discount"]],
    ["0", "0", []],
    ["0.01", "0", ["discount"]],
    ["100", "100", []],
    ["7.5", "7.49", ["discount"]],
  ])("for the discount %s and the limit %s are %j", (discount, limit, why) => {
    expect(
      approvalReasons([discounted(discount)], ["ok"], {
        approvalsOn: true,
        maxDiscountPercent: limit,
      }),
    ).toEqual(why);
  });

  it.each<[string, Items, Verdicts, string[]]>([
    ["a margin below the lowest", [LISTED], ["below-minimum"], ["margin"]],
    ["a product without a cost", [LISTED], ["unknown"], ["margin-unknown"]],
    ["an item typed by hand", [TYPED], ["unknown"], ["margin-unknown"]],
    [
      "a product without a price on any list",
      [UNLISTED],
      ["ok"],
      ["no-list-price"],
    ],
    [
      "a product that the list gives away",
      [{ ...LISTED, listPrice: "0" }],
      ["ok"],
      [],
    ],
    [
      "one wrong item after two right ones",
      [LISTED, LISTED, LISTED],
      ["ok", "ok", "below-minimum"],
      ["margin"],
    ],
    [
      "one wrong item before two right ones",
      [discounted("50"), LISTED, LISTED],
      ["ok", "ok", "ok"],
      ["discount"],
    ],
  ])("for %s are the right ones", (_name, items, verdicts, why) => {
    expect(approvalReasons(items, verdicts, LIMIT_10)).toEqual(why);
  });

  it.each<[Items, Verdicts, string[]]>([
    [[discounted("11")], ["below-minimum"], ["discount", "margin"]],
    [[discounted("11")], ["unknown"], ["discount", "margin-unknown"]],
    [
      [{ ...UNLISTED, discountPercent: "11" }],
      ["ok"],
      ["discount", "no-list-price"],
    ],
    [
      [LISTED, TYPED],
      ["below-minimum", "unknown"],
      ["margin", "margin-unknown"],
    ],
    [[UNLISTED], ["below-minimum"], ["margin", "no-list-price"]],
    [[UNLISTED], ["unknown"], ["margin-unknown", "no-list-price"]],
  ])("are both when there are two: %j %j", (items, verdicts, why) => {
    expect(approvalReasons(items, verdicts, LIMIT_10)).toEqual(why);
  });

  it("are all four in one order, each once, however the items go", () => {
    expect(
      approvalReasons(
        [UNLISTED, TYPED, LISTED, discounted("50")],
        ["ok", "unknown", "below-minimum", "ok"],
        LIMIT_10,
      ),
    ).toEqual(["discount", "margin", "margin-unknown", "no-list-price"]);
    expect(
      approvalReasons(
        [
          discounted("50"),
          discounted("60"),
          LISTED,
          LISTED,
          UNLISTED,
          UNLISTED,
        ],
        ["below-minimum", "below-minimum", "unknown", "unknown", "ok", "ok"],
        LIMIT_10,
      ),
    ).toEqual(["discount", "margin", "margin-unknown", "no-list-price"]);
  });

  it("are never there when approvals are turned off", () => {
    expect(
      approvalReasons(
        [discounted("50"), UNLISTED, TYPED],
        ["below-minimum", "unknown", "unknown"],
        { approvalsOn: false, maxDiscountPercent: "0" },
      ),
    ).toEqual([]);
  });

  const line = fc.record({
    item: fc.constantFrom(LISTED, UNLISTED, TYPED, discounted("10.01")),
    verdict: fc.constantFrom("ok", "below-minimum", "unknown" as const),
  });

  test.prop([fc.array(line, { minLength: 1, maxLength: 8 })])(
    "do not depend on the order of items or on an item that is repeated",
    (lines) => {
      const reasonsOf = (chosen: typeof lines) =>
        approvalReasons(
          chosen.map(({ item }) => item),
          chosen.map(({ verdict }) => verdict),
          LIMIT_10,
        );

      const reasons = reasonsOf(lines);

      expect(reasonsOf(lines.toReversed())).toEqual(reasons);
      expect(reasonsOf([...lines, ...lines])).toEqual(reasons);
    },
  );
});
