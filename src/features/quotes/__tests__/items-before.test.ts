import { describe, expect, it } from "vitest";
import { itemsBefore } from "../services/items-before";

const CABLE = {
  variantId: "cable",
  name: "Cable",
  unitPrice: "100",
  taxRateName: "Standard",
};
const LAMP = { ...CABLE, variantId: "lamp", name: "Lamp", unitPrice: "40" };
const DELIVERY = { ...CABLE, variantId: null, name: "Delivery" };

const second = (...items: (typeof CABLE | typeof DELIVERY)[]) => ({
  versionNumber: 2,
  items,
});

describe("what an item was before", () => {
  it.each([
    ["unitPrice", "110", "100"],
    ["name", "Cable 2027", "Cable"],
    ["taxRateName", "Reduced", "Standard"],
  ] as const)("has the old %s when only it changed", (field, now, old) => {
    expect(itemsBefore([{ ...CABLE, [field]: now }], second(CABLE))).toEqual([
      {
        versionNumber: 2,
        name: null,
        unitPrice: null,
        taxRateName: null,
        [field]: old,
      },
    ]);
  });

  it("has every old field when all changed", () => {
    expect(
      itemsBefore(
        [
          {
            variantId: "cable",
            name: "New",
            unitPrice: "1",
            taxRateName: "Exempt",
          },
        ],
        second(CABLE),
      ),
    ).toEqual([
      {
        versionNumber: 2,
        name: "Cable",
        unitPrice: "100",
        taxRateName: "Standard",
      },
    ]);
  });

  it("names no field of an item that is the same", () => {
    const [before] = itemsBefore([CABLE], second(CABLE));

    expect([
      before?.name ?? null,
      before?.unitPrice ?? null,
      before?.taxRateName ?? null,
    ]).toEqual([null, null, null]);
  });

  it("is found by the product, also in another order", () => {
    const raised = [
      { ...LAMP, unitPrice: "44" },
      { ...CABLE, unitPrice: "110" },
    ];

    expect(itemsBefore(raised, second(CABLE, DELIVERY, LAMP))).toMatchObject([
      { unitPrice: "40", name: null },
      { unitPrice: "100", name: null },
    ]);
  });

  it("is nothing for a new product, a typed item and a first version", () => {
    expect(itemsBefore([LAMP], second(CABLE))).toEqual([null]);
    expect(
      itemsBefore([{ ...DELIVERY, unitPrice: "1" }], second(DELIVERY)),
    ).toEqual([null]);
    expect(itemsBefore([CABLE, DELIVERY], null)).toEqual([null, null]);
    expect(itemsBefore([], second(CABLE))).toEqual([]);
  });

  it("keeps one place for each item", () => {
    expect(
      itemsBefore(
        [DELIVERY, { ...CABLE, unitPrice: "110" }, LAMP],
        second(CABLE),
      ),
    ).toEqual([
      null,
      {
        versionNumber: 2,
        name: null,
        unitPrice: "100",
        taxRateName: null,
      },
      null,
    ]);
  });
});
