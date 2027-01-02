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

import {
  callAs,
  readsOf,
  statementsOf,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createWorld,
  HIGH_ID,
  LOW_ID,
  MIDDLE_ID,
  NOW,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedSettings,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";
import { readPrice, searchProducts } from "./catalog-tools-fixture";
import { SECRETS, secretsIn, seedCosts, wholeText } from "./costs-fixture";

// WHY: in Warsaw it is already 2027-03-02, so a day counted in UTC is a wrong one.
const LATE_EVENING = new Date("2027-03-01T23:30:00.000Z");
const NO_PRICE = { price: null };

let world: World;

function priced(unitPrice: string, priceListName: string, currency = "PLN") {
  return { price: { unitPrice, currency, priceListName } };
}

async function seedCable(organizationId = world.orgA): Promise<string> {
  const { variantIds } = await seedProduct(
    organizationId,
    organizationId === world.orgA ? world.inA : world.inB,
    "Cable",
    [{ code: "A1", name: "10 m" }],
  );
  return variantIds[0] ?? "";
}

async function whileTableIsGone(
  table: string,
  run: () => Promise<void>,
): Promise<void> {
  await prisma.$executeRawUnsafe(`ALTER TABLE ${table} RENAME TO table_gone`);
  try {
    await run();
  } finally {
    await prisma.$executeRawUnsafe(`ALTER TABLE table_gone RENAME TO ${table}`);
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tool that searches products", () => {
  it("gives one item for each variant, with the label of the app and the unit", async () => {
    const cable = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
    ]);
    const service = await seedProduct(
      world.orgA,
      world.inA,
      "Fitting",
      [{ code: "F1" }],
      { unitId: world.inA.hour },
    );

    expect(await searchProducts()).toStrictEqual({
      items: [
        {
          variantId: cable.variantIds[0],
          code: "A1",
          name: "Cable, 10 m",
          unit: "pcs",
        },
        {
          variantId: cable.variantIds[1],
          code: "A2",
          name: "Cable, 20 m",
          unit: "pcs",
        },
        {
          variantId: service.variantIds[0],
          code: "F1",
          name: "Fitting",
          unit: "h",
        },
      ],
      hasMore: false,
    });
  });

  it.each([
    ["the code", "a2", ["A2"]],
    ["the name of the variant", "10 M", ["A1"]],
    ["the name of the product", "CABLE", ["A1", "A2"]],
    ["a percent sign as text", "%", []],
  ])("finds by %s", async (_field, search, codes) => {
    await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
    ]);
    await seedProduct(world.orgA, world.inA, "Pipe", [{ code: "P1" }]);

    const { items } = await searchProducts({ search });

    expect(items.map(({ code }) => code)).toEqual(codes);
  });

  it("leaves out archived variants, variants of archived products and another organization", async () => {
    await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    ]);
    await seedProduct(world.orgA, world.inA, "Cable old", [{ code: "A3" }], {
      archivedAt: SAVED_AT,
    });
    await seedProduct(world.orgB, world.inB, "Cable B", [{ code: "A4" }]);

    for (const input of [{}, { search: "cable" }]) {
      const { items } = await searchProducts(input);

      expect(items.map(({ code }) => code)).toEqual(["A1"]);
    }
  });

  it("has no repeat and no gap across pages when names and places are the same", async () => {
    await seedProduct(world.orgA, world.inA, "Cable", [
      { id: HIGH_ID, code: "A3", position: 0 },
      { id: LOW_ID, code: "A1", position: 0 },
      { id: MIDDLE_ID, code: "A2", position: 0 },
    ]);

    const first = await searchProducts({ limit: 2 });
    const second = await searchProducts({ limit: 2, offset: 2 });
    const full = await searchProducts({ limit: 3 });

    expect(first.items).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    expect(second.items).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect(full.hasMore).toBe(false);
    expect(
      [...first.items, ...second.items].map(({ code }) => code).toSorted(),
    ).toEqual(["A1", "A2", "A3"]);
  });

  it("names the id last in the order of the database", async () => {
    const statements = await statementsOf(() => searchProducts());

    expect(
      readsOf("catalog_product_variants", statements).map(({ text }) => text),
    ).toContainEqual(expect.stringMatching(/ORDER BY [^()]*"id" ASC/i));
  });
});

describe("the tool that reads a price", () => {
  let cable: string;

  beforeEach(async () => {
    cable = await seedCable();
  });

  it("gives the price of the group for a company, and the price for everybody without one", async () => {
    await seedSettings(world.orgA);
    const group = await seedGroup(world.orgA, "Wholesale", "wholesale");
    const inGroup = await seedCustomer(world.orgA, "Acme", { groupId: group });
    const outside = await seedCustomer(world.orgA, "Beta");
    await seedPriceList(world.orgA, "Standard", {
      prices: [[cable, "0", "20"]],
    });
    await seedPriceList(world.orgA, "Partners", {
      forEveryone: false,
      groupIds: [group],
      prices: [[cable, "0", "15.5"]],
    });

    expect(
      await readPrice({ variantId: cable, companyId: inGroup }),
    ).toStrictEqual(priced("15.5", "Partners"));
    expect(
      await readPrice({ variantId: cable, companyId: outside }),
    ).toStrictEqual(priced("20", "Standard"));
    expect(await readPrice({ variantId: cable })).toStrictEqual(
      priced("20", "Standard"),
    );
  });

  it("counts for the quantity 1 when none is given", async () => {
    await seedSettings(world.orgA);
    await seedPriceList(world.orgA, "Standard", {
      prices: [
        [cable, "0", "25"],
        [cable, "1", "20"],
        [cable, "2", "15"],
      ],
    });

    expect(await readPrice({ variantId: cable })).toStrictEqual(
      priced("20", "Standard"),
    );
    expect(
      await readPrice({ variantId: cable, quantity: "2.5" }),
    ).toStrictEqual(priced("15", "Standard"));
    expect(
      await readPrice({ variantId: cable, quantity: "0.5" }),
    ).toStrictEqual(priced("25", "Standard"));
  });

  it("counts for today in the timezone of the organization when no day is given", async () => {
    vi.setSystemTime(LATE_EVENING);
    await prisma.organization.update({
      where: { id: world.orgA },
      data: { timezone: "Europe/Warsaw" },
    });
    await seedSettings(world.orgA);
    for (const [name, day, price] of [
      ["First", "2027-03-01", "11"],
      ["Second", "2027-03-02", "12"],
      ["Third", "2027-03-03", "13"],
    ] as const) {
      await seedPriceList(world.orgA, name, {
        validFrom: day,
        validTo: day,
        prices: [[cable, "0", price]],
      });
    }

    expect(await readPrice({ variantId: cable })).toStrictEqual(
      priced("12", "Second"),
    );
    expect(
      await readPrice({ variantId: cable, day: "2027-03-03" }),
    ).toStrictEqual(priced("13", "Third"));
  });

  it("gives nothing today from a list that starts later", async () => {
    await seedSettings(world.orgA);
    await seedPriceList(world.orgA, "Future", {
      validFrom: "2027-03-02",
      prices: [[cable, "0", "20"]],
    });

    expect(await readPrice({ variantId: cable })).toStrictEqual(NO_PRICE);
  });

  it("uses the currency of the settings, or the one that is asked for", async () => {
    await seedSettings(world.orgA, { currency: "EUR" });
    await seedPriceList(world.orgA, "Home", { prices: [[cable, "0", "20"]] });
    await seedPriceList(world.orgA, "Export", {
      currency: "EUR",
      prices: [[cable, "0", "5"]],
    });

    expect(await readPrice({ variantId: cable })).toStrictEqual(
      priced("5", "Export", "EUR"),
    );
    expect(
      await readPrice({ variantId: cable, currency: "PLN" }),
    ).toStrictEqual(priced("20", "Home"));
    expect(
      await readPrice({ variantId: cable, currency: "USD" }),
    ).toStrictEqual(NO_PRICE);
  });

  it("gives null without a currency anywhere, also when another organization has one", async () => {
    await seedSettings(world.orgB);
    await seedPriceList(world.orgA, "Home", { prices: [[cable, "0", "20"]] });

    expect(await readPrice({ variantId: cable })).toStrictEqual(NO_PRICE);
    expect(
      await readPrice({ variantId: cable, currency: "PLN" }),
    ).toStrictEqual(priced("20", "Home"));
  });

  describe("with a price for everybody", () => {
    beforeEach(async () => {
      await seedSettings(world.orgA);
      await seedPriceList(world.orgA, "Standard", {
        prices: [[cable, "0", "20"]],
      });
    });

    it("gives null for a product that is foreign, unknown, archived or has no price", async () => {
      await seedSettings(world.orgB);
      const foreign = await seedCable(world.orgB);
      await seedPriceList(world.orgB, "Foreign", {
        prices: [[foreign, "0", "99"]],
      });
      const { variantIds } = await seedProduct(world.orgA, world.inA, "Pipe", [
        { code: "P1" },
        { code: "P2", archivedAt: SAVED_AT },
      ]);
      const [unpriced = "", archived = ""] = variantIds;
      await seedPriceList(world.orgA, "Of archived", {
        prices: [[archived, "0", "9"]],
      });

      for (const variantId of [foreign, UNKNOWN_ID, unpriced, archived]) {
        expect(await readPrice({ variantId })).toStrictEqual(NO_PRICE);
      }
    });

    it("gives null for a company that is foreign, unknown or archived", async () => {
      const foreign = await seedCustomer(world.orgB, "Foreign");
      const archived = await seedCustomer(world.orgA, "Old", {
        archivedAt: SAVED_AT,
      });

      for (const companyId of [foreign, UNKNOWN_ID, archived]) {
        expect(await readPrice({ variantId: cable, companyId })).toStrictEqual(
          NO_PRICE,
        );
      }
    });

    it.each(["", "A1", "' OR 1=1 --"])(
      "gives null for the text %j in place of an id",
      async (text) => {
        expect(await readPrice({ variantId: text })).toStrictEqual(NO_PRICE);
        expect(
          await readPrice({ variantId: cable, companyId: text }),
        ).toStrictEqual(NO_PRICE);
      },
    );

    it.each([
      { quantity: "abc" },
      { quantity: "-1" },
      { quantity: "" },
      { quantity: "1e3" },
      { currency: "zzz" },
      { currency: "" },
    ])("gives no price for %j", async (wrong) => {
      const [answer] = await Promise.allSettled([
        readPrice({ variantId: cable, ...wrong }),
      ]);

      expect([undefined, null]).toContain(
        answer.status === "fulfilled" ? answer.value.price : undefined,
      );
    });

    it("does not hide that a quantity does not fit the unit", async () => {
      await expect(
        readPrice({ variantId: cable, quantity: "1.55" }),
      ).rejects.toMatchObject({ code: "catalog.invalid-quantity" });
    });

    it.each(["contact_companies", "catalog_price_list_items"])(
      "does not hide that the database failed on %s",
      async (table) => {
        const companyId = await seedCustomer(world.orgA, "Acme");

        await whileTableIsGone(table, () =>
          expect(
            readPrice({ variantId: cable, companyId }),
          ).rejects.toMatchObject({ code: "P2021" }),
        );
      },
    );
  });
});

describe("the answers to an owner, who may see costs", () => {
  it("have no cost and no margin, under any name", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [{ code: "A1" }],
    );
    const [variantId = ""] = variantIds;
    await seedCosts(world.orgA, id, {
      minimum: SECRETS.minimum,
      costs: [[variantId, SECRETS.cost]],
    });
    await seedSettings(world.orgA, {
      defaultMinMarginPercent: SECRETS.defaultMinimum,
    });
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variantId, "0", "20"]],
    });
    await signInAs(world.olga, world.orgA);

    const products = await searchProducts();
    const price = await readPrice({ variantId });

    expect(products.items).toStrictEqual([
      { variantId, code: "A1", name: "Cable", unit: "pcs" },
    ]);
    expect(price).toStrictEqual(priced("20", "Standard"));
    expect(secretsIn(wholeText([products, price]))).toEqual([]);
    expect(wholeText([products, price])).not.toMatch(/cost|margin|discount/i);
  });
});

describe("the tools of the catalog called by an AI app", () => {
  it("answer for the organization of the token", async () => {
    signOut();
    const variantId = await seedCable();
    await seedSettings(world.orgA);
    await seedSettings(world.orgB);
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variantId, "0", "20"]],
    });
    const marek = { userId: world.marek.id, organizationId: world.orgA };
    const celina = { userId: world.celina.id, organizationId: world.orgB };

    expect(await callAs(marek, "catalog.search-products")).toEqual({
      items: [{ variantId, code: "A1", name: "Cable, 10 m", unit: "pcs" }],
      hasMore: false,
    });
    expect(await callAs(marek, "catalog.get-price", { variantId })).toEqual(
      priced("20", "Standard"),
    );
    expect(await callAs(celina, "catalog.search-products")).toEqual({
      items: [],
      hasMore: false,
    });
    expect(await callAs(celina, "catalog.get-price", { variantId })).toEqual(
      NO_PRICE,
    );
  });
});

describe("a visitor without a session", () => {
  it("is refused by both tools, also with text that is not an id", async () => {
    signOut();

    await expect(searchProducts()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    for (const variantId of [UNKNOWN_ID, "not an id"]) {
      await expect(readPrice({ variantId })).rejects.toMatchObject(
        REDIRECT_TO_SIGN_IN,
      );
    }
  });
});
