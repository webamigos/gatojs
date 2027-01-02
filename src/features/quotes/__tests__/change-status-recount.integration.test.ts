import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  change,
  createApprovalWorld,
  expectNothingMoves,
  PRICES_CHANGED,
  savedItem,
  seedDraft,
  setListPrice,
  storedVersion,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  PRICE_MISSING,
  signInAs,
  storedItems,
} from "./quotes-fixture";

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a draft counted again", () => {
  it("is stopped when one of two items changed and the sums did not", async () => {
    const quote = await seedDraft(world, {
      version: {
        net: "100",
        tax: "23",
        gross: "123",
        approvalReasons: ["discount", "margin"],
      },
      items: [
        savedItem(world, world.goods.x),
        savedItem(world, world.goods.y, { discountPercent: "100", net: "0" }),
      ],
    });
    await setListPrice(world.goods.y, "110");

    expect(await change(quote, "submit")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { listPrice: "100", unitPrice: "100", net: "100" },
      { listPrice: "110", unitPrice: "110", net: "0" },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      net: "100",
      tax: "23",
      gross: "123",
    });
  });

  it("is stopped when only the percent of a rate changed and the sums did not", async () => {
    const quote = await seedDraft(world, {
      version: {
        net: "100",
        tax: "23",
        gross: "123",
        approvalReasons: ["discount", "margin-unknown"],
      },
      items: [
        savedItem(world, world.goods.x),
        savedItem(world, world.own.lamp, {
          listPrice: "40",
          unitPrice: "40",
          discountPercent: "100",
          net: "0",
          taxRateId: world.inA.reduced,
          taxRateName: "Reduced",
          taxPercent: "8.5",
        }),
      ],
    });
    await withoutTenantScope("test seed", () =>
      prisma.taxRate.updateMany({
        where: { id: world.inA.reduced },
        data: { percent: "5" },
      }),
    );

    expect(await change(quote, "submit")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { taxPercent: "23" },
      { taxPercent: "5", unitPrice: "40", net: "0" },
    ]);
  });

  it.each([
    ["net", { net: "89.99", tax: "20.7", gross: "110.69" }],
    ["tax", { net: "90", tax: "20.69", gross: "110.69" }],
  ])(
    "is stopped when only the saved %s is not the sum of its items",
    async (_sum, sums) => {
      const quote = await seedDraft(world, withinTheLimit(world), sums);

      expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
      expect(await storedVersion(quote.versionId)).toMatchObject({
        status: "draft",
        net: "90",
        tax: "20.7",
        gross: "110.7",
      });
    },
  );

  it("keeps the places of items that were saved in another order", async () => {
    const quote = await seedDraft(world, {
      version: { net: "300", tax: "69", gross: "369" },
      items: [
        savedItem(world, world.goods.y, { position: 2 }),
        savedItem(world, world.goods.x, { position: 0 }),
        savedItem(world, null, {
          position: 1,
          name: "Delivery",
          listPrice: null,
          priceListName: null,
        }),
      ],
    });
    // WHY: with fresh statistics Postgres reads a small table as it was written, not by its index.
    await prisma.$executeRawUnsafe("ANALYZE quote_items");
    await setListPrice(world.goods.x, "110");

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { position: 0, variantId: world.goods.x, net: "110" },
      { position: 1, variantId: null, name: "Delivery", net: "100" },
      { position: 2, variantId: world.goods.y, net: "100" },
    ]);
  });

  it("keeps a typed price of a product without one when another item changed", async () => {
    const quote = await seedDraft(world, {
      version: { net: "170", tax: "39.1", gross: "209.1" },
      items: [
        savedItem(world, world.goods.x),
        savedItem(world, world.goods.unlisted, {
          listPrice: null,
          priceListName: null,
          unitPrice: "70",
          net: "70",
        }),
      ],
    });
    await setListPrice(world.goods.x, "110");

    expect(await change(quote, "submit")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "110", listPrice: "110" },
      {
        variantId: world.goods.unlisted,
        unitPrice: "70",
        listPrice: null,
        net: "70",
      },
    ]);
  });

  it("does not keep the price of a list that no longer has the product", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await withoutTenantScope("test seed", () =>
      prisma.priceListItem.deleteMany({ where: { variantId: world.goods.x } }),
    );

    await expectNothingMoves(() => change(quote, "confirm"), PRICE_MISSING);
  });
});
