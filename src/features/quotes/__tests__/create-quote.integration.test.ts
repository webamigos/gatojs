import {
  afterAll,
  afterEach,
  beforeAll,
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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { QuoteInput } from "../contracts/quote.schemas";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import {
  allowQuoteWrites,
  AMOUNT_TOO_LARGE,
  archiveCompany,
  audits,
  COMPANY_NOT_FOUND,
  createQuotesWorld,
  forgetQuoteTraces,
  INVALID_INPUT,
  INVALID_QUANTITY,
  leaveOrganization,
  NOW,
  OWNER_NOT_MEMBER,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  PRICE_MISSING,
  quoteInput,
  received,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedTaxRate,
  sentEvents,
  signInAs,
  storedItems,
  storedQuote,
  storedQuotes,
  storedSums,
  storedVersions,
  TAX_RATE_NOT_FOUND,
  typedItem,
  UNKNOWN_ID,
  VARIANT_NOT_FOUND,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function create(fields: Partial<QuoteInput> = {}) {
  return createQuoteCommand(quoteInput(world.own, fields));
}

async function created(fields: Partial<QuoteInput> = {}): Promise<string> {
  const result = await create(fields);
  expect(result).toMatchObject({ success: true });
  return result.data?.id ?? "";
}

async function itemsOf(quoteId: string) {
  const [version] = await storedVersions(quoteId);
  return storedItems(version?.id ?? "");
}

async function numberOf(quoteId: string): Promise<string | undefined> {
  return (await storedQuote(quoteId))?.number;
}

async function expectNothingSaved(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedQuotes();
  expect(await attempt()).toEqual(refusal);
  expect(await storedQuotes()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a new quote", () => {
  it("is a draft with a number, copies from the catalog and counted amounts", async () => {
    const id = await created({
      personId: world.own.anna,
      ownerId: world.olga.id,
      introduction: " Hello ",
      terms: "",
      internalNote: "Call first",
      items: [
        { variantId: world.own.cable, quantity: "2", discountPercent: "10" },
        typedItem(world.inA.reduced, {
          code: "D1",
          description: "To the door",
          quantity: "1.125",
        }),
      ],
    });

    const [version, ...others] = await storedVersions(id);
    expect(others).toEqual([]);
    expect(await storedQuote(id)).toMatchObject({
      organizationId: world.orgA,
      number: "Q/1/2027",
      companyId: world.own.northwind,
      personId: world.own.anna,
      ownerId: world.olga.id,
      currency: "PLN",
      currentVersionId: version?.id,
      archivedAt: null,
    });
    expect(version).toMatchObject({
      organizationId: world.orgA,
      versionNumber: 1,
      status: "draft",
      statusSince: NOW,
      validUntil: new Date("2027-03-31T00:00:00.000Z"),
      introduction: "Hello",
      terms: null,
      internalNote: "Call first",
      createdById: world.marek.id,
      submittedById: null,
      submittedAt: null,
      sentAt: null,
      buyer: null,
      calculation: 1,
    });
    expect(await storedSums(id)).toEqual([
      { net: "236.25", tax: "46.18", gross: "282.43" },
    ]);
    expect(await itemsOf(id)).toMatchObject([
      {
        organizationId: world.orgA,
        position: 0,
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
        discountPercent: "10",
        net: "180",
        taxRateId: world.inA.standard,
        taxRateName: "Standard",
        taxPercent: "23",
      },
      {
        organizationId: world.orgA,
        position: 1,
        variantId: null,
        code: "D1",
        name: "Delivery",
        description: "To the door",
        unitName: "pcs",
        quantityDigits: 3,
        quantity: "1.125",
        listPrice: null,
        priceListName: null,
        unitPrice: "50",
        discountPercent: "0",
        net: "56.25",
        taxRateId: world.inA.reduced,
        taxRateName: "Reduced",
        taxPercent: "8.5",
      },
    ]);
  });

  it("is sent as one event without names and is in the log", async () => {
    const id = await created({ personId: world.own.anna });
    const [version] = await storedVersions(id);

    expect(sentEvents()).toEqual([
      {
        name: "quotes.created",
        payload: {
          quoteId: id,
          number: "Q/1/2027",
          versionId: version?.id,
          versionNumber: 1,
        },
      },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        action: "quotes.created",
        entityType: "quotes.quote",
        entityId: id,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/Anna|Nowak/);
  });

  it("gives the sums of the spec", async () => {
    const reduced = await seedTaxRate(world.orgA, "8%", "8");
    const item = (taxRateId: string, fields: object) =>
      typedItem(taxRateId, fields);
    const first = {
      quantity: "3",
      unitPrice: "19.99",
      discountPercent: "10",
    };
    const second = { quantity: "7", unitPrice: "4.35" };

    expect(
      await storedSums(
        await created({
          items: [
            item(world.inA.standard, first),
            item(world.inA.standard, second),
          ],
        }),
      ),
    ).toEqual([{ net: "84.42", tax: "19.42", gross: "103.84" }]);
    expect(
      await storedSums(
        await created({
          items: [item(world.inA.standard, first), item(reduced, second)],
        }),
      ),
    ).toEqual([{ net: "84.42", tax: "14.85", gross: "99.27" }]);
    expect(
      await storedSums(
        await created({
          currency: "JPY",
          items: [
            item(await seedTaxRate(world.orgA, "10%", "10"), {
              quantity: "3",
              unitPrice: "333",
              discountPercent: "5",
            }),
          ],
        }),
      ),
    ).toEqual([{ net: "949", tax: "95", gross: "1044" }]);
  });

  it("keeps the order of 200 items", async () => {
    const id = await created({
      items: Array.from({ length: 200 }, (_, index) =>
        typedItem(world.own.exempt, {
          name: `Item ${index}`,
          unitPrice: "1",
          description: "d".repeat(2000),
        }),
      ),
    });

    const items = await itemsOf(id);
    expect(items).toHaveLength(200);
    expect([items[0]?.name, items[7]?.name, items[199]?.name]).toEqual([
      "Item 0",
      "Item 7",
      "Item 199",
    ]);
    expect(await storedSums(id)).toEqual([
      { net: "200", tax: "0", gross: "200" },
    ]);
  });
});

describe("the number of a quote", () => {
  it("is different for two people at the same moment", async () => {
    const ids = await Promise.all([created(), created()]);

    expect((await Promise.all(ids.map(numberOf))).toSorted()).toEqual([
      "Q/1/2027",
      "Q/2/2027",
    ]);
  });

  it("is counted for each organization alone", async () => {
    await created();
    await signInAs(world.celina, world.orgB);

    const result = await createQuoteCommand(quoteInput(world.foreign));

    expect(await numberOf(result.data?.id ?? "")).toBe("Q/1/2027");
  });

  it("has the year of the day in the timezone of the organization", async () => {
    vi.setSystemTime(new Date("2027-12-31T22:30:00.000Z"));
    expect(await numberOf(await created({ validUntil: "2028-01-31" }))).toBe(
      "Q/1/2027",
    );

    vi.setSystemTime(new Date("2027-12-31T23:30:00.000Z"));
    expect(await numberOf(await created({ validUntil: "2028-01-31" }))).toBe(
      "Q/1/2028",
    );
  });

  it("is not used up when a later step fails", async () => {
    await refuseQuoteWrites(["quote_items"]);
    try {
      await expectNothingSaved(() => create(), SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }

    expect(await numberOf(await created())).toBe("Q/1/2027");
  });
});

describe("the price of an item", () => {
  it("is the one for the group of the company, from the quantity, today", async () => {
    const groupId = await seedGroup(world.orgA, "Wholesale", "wholesale");
    await withoutTenantScope("test seed", () =>
      prisma.company.updateMany({
        where: { id: world.own.northwind },
        data: { groupId },
      }),
    );
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [groupId],
      validFrom: "2027-03-02",
      prices: [[world.own.cable, "10", "80"]],
    });
    const items = [
      { variantId: world.own.cable, quantity: "10", discountPercent: "0" },
      { variantId: world.own.cable, quantity: "9", discountPercent: "0" },
    ];

    expect(await itemsOf(await created({ items }))).toMatchObject([
      { unitPrice: "100", priceListName: "Standard" },
      { unitPrice: "100", priceListName: "Standard" },
    ]);

    vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));

    expect(await itemsOf(await created({ items }))).toMatchObject([
      { unitPrice: "80", listPrice: "80", priceListName: "Wholesale" },
      { unitPrice: "100", listPrice: "100", priceListName: "Standard" },
    ]);
    expect(
      await itemsOf(await created({ items, companyId: world.own.contoso })),
    ).toMatchObject([{ unitPrice: "100" }, { unitPrice: "100" }]);
  });

  it.each(["1", "100"])(
    "from a list cannot be typed, also as %s",
    async (unitPrice) => {
      await expectNothingSaved(
        () =>
          create({
            items: [
              {
                variantId: world.own.cable,
                quantity: "1",
                discountPercent: "0",
                unitPrice,
              },
            ],
          }),
        INVALID_INPUT,
      );
    },
  );

  it("is typed for a product without a price on any list", async () => {
    const item = {
      variantId: world.own.unpriced,
      quantity: "2",
      discountPercent: "0",
    };

    await expectNothingSaved(() => create({ items: [item] }), PRICE_MISSING);
    expect(
      await itemsOf(await created({ items: [{ ...item, unitPrice: "7.5" }] })),
    ).toMatchObject([
      {
        variantId: world.own.unpriced,
        code: "Z1",
        unitPrice: "7.5",
        listPrice: null,
        priceListName: null,
        net: "15",
      },
    ]);
  });

  it("can be typed as zero, which is not a missing one", async () => {
    expect(
      await itemsOf(
        await created({
          items: [
            {
              variantId: world.own.unpriced,
              quantity: "2",
              discountPercent: "0",
              unitPrice: "0",
            },
          ],
        }),
      ),
    ).toMatchObject([{ unitPrice: "0", net: "0" }]);
  });

  it("is missing in a currency without a list", async () => {
    await expectNothingSaved(() => create({ currency: "EUR" }), PRICE_MISSING);
  });
});

describe("a refused quote", () => {
  it.each<
    [string, () => Partial<QuoteInput> | Promise<Partial<QuoteInput>>, object]
  >([
    [
      "an amount above the limit",
      () => ({
        items: [
          typedItem(world.own.exempt, {
            unitPrice: "500000000000000",
            quantity: "2",
          }),
        ],
      }),
      AMOUNT_TOO_LARGE,
    ],
    [
      "only the gross above the limit",
      () => ({
        items: [typedItem(world.inA.standard, { unitPrice: "900000000000" })],
      }),
      AMOUNT_TOO_LARGE,
    ],
    ["no items", () => ({ items: [] }), INVALID_INPUT],
    [
      "201 items",
      () => ({
        items: Array.from({ length: 201 }, () => typedItem(world.own.exempt)),
      }),
      INVALID_INPUT,
    ],
    [
      "a discount of 100.01",
      () => ({
        items: [typedItem(world.own.exempt, { discountPercent: "100.01" })],
      }),
      INVALID_INPUT,
    ],
    [
      "a total sent by the browser",
      () => ({ gross: "1" }) as Partial<QuoteInput>,
      INVALID_INPUT,
    ],
    [
      "a last day more than five years ahead",
      () => ({ validUntil: "2032-03-02" }),
      INVALID_INPUT,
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
      INVALID_QUANTITY,
    ],
    [
      "a company of B",
      () => ({ companyId: world.foreign.northwind }),
      COMPANY_NOT_FOUND,
    ],
    [
      "an unknown company",
      () => ({ companyId: UNKNOWN_ID }),
      COMPANY_NOT_FOUND,
    ],
    [
      "an archived company",
      async () => {
        await archiveCompany(world.own.northwind);
        return {};
      },
      COMPANY_NOT_FOUND,
    ],
    [
      "an archived company and only typed items",
      async () => {
        await archiveCompany(world.own.northwind);
        return { items: [typedItem(world.own.exempt)] };
      },
      COMPANY_NOT_FOUND,
    ],
    [
      "a person of another company",
      () => ({ personId: world.own.ewa }),
      PERSON_NOT_LINKED,
    ],
    [
      "a person of B",
      () => ({ personId: world.foreign.anna }),
      PERSON_NOT_FOUND,
    ],
    [
      "a salesperson of B",
      () => ({ ownerId: world.celina.id }),
      OWNER_NOT_MEMBER,
    ],
    [
      "a salesperson who left",
      async () => {
        await leaveOrganization(world.olga, world.orgA);
        return { ownerId: world.olga.id };
      },
      OWNER_NOT_MEMBER,
    ],
    [
      "a product of B",
      () => ({
        items: [
          {
            variantId: world.foreign.cable,
            quantity: "1",
            discountPercent: "0",
          },
        ],
      }),
      VARIANT_NOT_FOUND,
    ],
    [
      "one archived product among others",
      async () => {
        const { variantIds } = await seedProduct(
          world.orgA,
          world.inA,
          "Old",
          [{ code: "O1" }],
          { archivedAt: SAVED_AT },
        );
        return {
          items: [
            { variantId: world.own.cable, quantity: "1", discountPercent: "0" },
            {
              variantId: variantIds[0] ?? "",
              quantity: "1",
              discountPercent: "0",
            },
          ],
        };
      },
      VARIANT_NOT_FOUND,
    ],
    [
      "a tax rate of B",
      () => ({ items: [typedItem(world.foreign.exempt)] }),
      TAX_RATE_NOT_FOUND,
    ],
    [
      "an archived tax rate",
      async () => ({
        items: [
          typedItem(
            await seedTaxRate(world.orgA, "Old", "22", {
              archivedAt: SAVED_AT,
            }),
          ),
        ],
      }),
      TAX_RATE_NOT_FOUND,
    ],
  ])("with %s saves nothing", async (_name, fields, refusal) => {
    const input = await fields();
    await expectNothingSaved(() => create(input), refusal);
  });

  it("does not stop a gross of exactly the largest amount", async () => {
    const id = await created({
      items: [typedItem(world.own.exempt, { unitPrice: "999999999999.99" })],
    });

    expect(await storedSums(id)).toEqual([
      { net: "999999999999.99", tax: "0", gross: "999999999999.99" },
    ]);
  });
});
