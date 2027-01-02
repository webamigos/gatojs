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

import { prisma } from "@/shared/lib/prisma";
import type { PreviewTotalsInput } from "../contracts/quote.schemas";
import { previewTotalsQuery } from "../services/queries/preview-totals-query";
import {
  archiveCompany,
  createQuotesWorld,
  NOW,
  seedPriceList,
  signInAs,
  storedQuotes,
  typedItem,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function preview(fields: object = {}) {
  return previewTotalsQuery({
    companyId: world.own.northwind,
    currency: "PLN",
    items: [
      { variantId: world.own.cable, quantity: "2", discountPercent: "10" },
    ],
    ...fields,
  } satisfies Partial<PreviewTotalsInput>);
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

const CABLE = {
  code: "X1",
  name: "Cable, 10 m",
  unitName: "pcs",
  quantityDigits: 1,
  taxRateName: "Standard",
  listPrice: "100",
  priceListName: "Standard",
  unitPrice: "100",
  net: "180",
};

describe("the preview of a quote", () => {
  it("counts catalog and typed items and saves nothing", async () => {
    const before = await storedQuotes();

    expect(
      await preview({
        items: [
          { variantId: world.own.cable, quantity: "2", discountPercent: "10" },
          typedItem(world.inA.reduced, { quantity: "1.125" }),
        ],
      }),
    ).toEqual({
      items: [
        CABLE,
        {
          code: null,
          name: "Delivery",
          unitName: "pcs",
          quantityDigits: 3,
          taxRateName: "Reduced",
          listPrice: null,
          priceListName: null,
          unitPrice: "50",
          net: "56.25",
        },
      ],
      totals: {
        net: "236.25",
        tax: "46.18",
        gross: "282.43",
        rates: [
          {
            taxRateId: world.inA.standard,
            taxRateName: "Standard",
            net: "180",
            tax: "41.4",
          },
          {
            taxRateId: world.inA.reduced,
            taxRateName: "Reduced",
            net: "56.25",
            tax: "4.78",
          },
        ],
      },
    });
    expect(await storedQuotes()).toEqual(before);
  });

  it("has a product without a price and no totals", async () => {
    const unpriced = {
      variantId: world.own.unpriced,
      quantity: "2",
      discountPercent: "0",
    };

    expect(await preview({ items: [unpriced] })).toMatchObject({
      items: [{ name: "Special", listPrice: null, unitPrice: null, net: null }],
      totals: null,
    });
    expect(
      await preview({ items: [{ ...unpriced, unitPrice: "7.5" }] }),
    ).toMatchObject({
      items: [{ listPrice: null, unitPrice: "7.5", net: "15" }],
      totals: { net: "15", tax: "3.45", gross: "18.45" },
    });
  });

  it("has null in the place of a product of B, and no totals", async () => {
    expect(
      await preview({
        items: [
          {
            variantId: world.foreign.cable,
            quantity: "1",
            discountPercent: "0",
          },
          { variantId: world.own.cable, quantity: "2", discountPercent: "10" },
        ],
      }),
    ).toMatchObject({ items: [null, { name: "Cable, 10 m" }], totals: null });
  });

  it("works before a company is chosen and after it was archived", async () => {
    expect(await preview({ companyId: null })).toMatchObject({
      items: [CABLE],
      totals: { gross: "221.4" },
    });

    await archiveCompany(world.own.northwind);

    expect(await preview()).toMatchObject({ totals: { gross: "221.4" } });
  });

  it("does not count with a typed price when the product has one", async () => {
    const unitPrice = await preview({
      items: [
        {
          variantId: world.own.cable,
          quantity: "1",
          discountPercent: "0",
          unitPrice: "1",
        },
      ],
    }).then(
      ({ items }) => items[0]?.unitPrice,
      ({ code }: { code: string }) => code,
    );

    expect(["100", "core.invalid-input"]).toContain(unitPrice);
  });

  it("uses a list that starts today in the timezone of the organization", async () => {
    await seedPriceList(world.orgA, "Spring", {
      validFrom: "2027-03-02",
      prices: [[world.own.cable, "0", "90"]],
    });
    expect(await preview()).toMatchObject({ items: [{ unitPrice: "100" }] });

    vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));

    expect(await preview()).toMatchObject({ items: [{ unitPrice: "90" }] });
  });

  it.each<[string, () => object, string]>([
    [
      "a company of B",
      () => ({ companyId: world.foreign.northwind }),
      "contacts.company-not-found",
    ],
    [
      "a tax rate of B",
      () => ({ items: [typedItem(world.foreign.exempt)] }),
      "catalog.tax-rate-not-found",
    ],
    [
      "a quantity that does not fit the unit",
      () => ({
        items: [
          {
            variantId: world.own.cable,
            quantity: "1.25",
            discountPercent: "0",
          },
        ],
      }),
      "catalog.invalid-quantity",
    ],
    [
      "an amount above the limit",
      () => ({
        items: [typedItem(world.own.exempt, { unitPrice: "1000000000000" })],
      }),
      "quotes.amount-too-large",
    ],
    ["no items", () => ({ items: [] }), "core.invalid-input"],
    ["a total", () => ({ gross: "1" }), "core.invalid-input"],
  ])("refuses %s", async (_name, fields, code) => {
    await expect(preview(fields())).rejects.toMatchObject({
      name: "DomainError",
      code,
    });
  });
});
