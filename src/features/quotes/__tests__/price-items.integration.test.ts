import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { priceItems, type ItemsToPrice } from "../services/price-items";
import {
  archiveCompany,
  createQuotesWorld,
  NOW,
  seedPriceList,
  seedProduct,
  signInAs,
  typedItem,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

async function price(fields: Partial<ItemsToPrice>) {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) =>
      priceItems(tx, context, {
        companyId: world.own.northwind,
        mayCompanyBeArchived: false,
        currency: "PLN",
        items: [],
        ...fields,
      }),
    ),
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const line = (variantId: string, fields: object = {}) => ({
  variantId,
  quantity: "1",
  discountPercent: "0",
  ...fields,
});

describe("the items of a quote with their prices", () => {
  it("keep their places between typed and missing ones", async () => {
    const priced = await price({
      items: [
        typedItem(world.own.exempt),
        line(UNKNOWN_ID),
        line(world.own.lamp),
        line(world.foreign.cable),
        line(world.own.cable, { quantity: "2", discountPercent: "10" }),
      ],
    });

    expect(priced).toEqual([
      {
        variantId: null,
        code: null,
        name: "Delivery",
        description: null,
        unitName: "pcs",
        quantityDigits: 3,
        quantity: "1",
        listPrice: null,
        priceListName: null,
        unitPrice: "50",
        hasNeedlessPrice: false,
        discountPercent: "0",
        taxRateId: world.own.exempt,
        taxRateName: "Exempt",
        taxPercent: "0",
      },
      null,
      expect.objectContaining({
        variantId: world.own.lamp,
        name: "Lamp",
        description: "LED",
        unitPrice: "40",
        taxRateName: "Reduced",
        taxPercent: "8.5",
      }),
      null,
      {
        variantId: world.own.cable,
        code: "X1",
        name: "Cable, 10 m",
        description: "Copper",
        unitName: "pcs",
        quantityDigits: 1,
        quantity: "2",
        listPrice: "100",
        priceListName: "Standard",
        unitPrice: "100",
        hasNeedlessPrice: false,
        discountPercent: "10",
        taxRateId: world.inA.standard,
        taxRateName: "Standard",
        taxPercent: "23",
      },
    ]);
  });

  it("have a needless price only when the catalog has one", async () => {
    expect(
      await price({
        items: [
          line(world.own.cable, { unitPrice: "1" }),
          line(world.own.unpriced, { unitPrice: "1" }),
          line(world.own.unpriced),
        ],
      }),
    ).toMatchObject([
      { hasNeedlessPrice: true, unitPrice: "100", listPrice: "100" },
      { hasNeedlessPrice: false, unitPrice: "1", listPrice: null },
      { hasNeedlessPrice: false, unitPrice: null, listPrice: null },
    ]);
  });

  it.each(["", null])(
    "have no description when the one of the product is %j",
    async (description) => {
      const { variantIds } = await seedProduct(
        world.orgA,
        world.inA,
        "Plain",
        [{ code: "P1" }],
        { description },
      );
      const [plain = ""] = variantIds;
      await seedPriceList(world.orgA, "Plain", { prices: [[plain, "0", "5"]] });

      expect(await price({ items: [line(plain)] })).toMatchObject([
        { variantId: plain, description: null, unitPrice: "5" },
      ]);
    },
  );

  it("are for an archived company only when it is allowed", async () => {
    await archiveCompany(world.own.northwind);
    const items = [line(world.own.cable)];

    await expect(price({ items })).rejects.toMatchObject({
      code: "contacts.company-not-found",
    });
    expect(await price({ items, mayCompanyBeArchived: true })).toMatchObject([
      { unitPrice: "100" },
    ]);
  });
});
