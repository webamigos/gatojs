import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { seenQueries } from "@/test/integration/query-scopes";
import { priceFor, type FoundPrice, type PriceRequest } from "../api";
import {
  createWorld,
  SAVED_AT,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedUnit,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

const MADE_LATER = new Date("2027-03-01T09:30:00.000Z");
const NO_PRICE = { status: "no-price" };
const MISSING = { status: "not-found" };

let world: World;
let variant: string;
let group: string;
let customer: string;

async function pricesFor(
  request: Partial<PriceRequest> = {},
): Promise<FoundPrice[]> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => {
      seenQueries.length = 0;
      return priceFor(tx, context, {
        companyId: null,
        currency: "PLN",
        day: "2027-03-15",
        lines: [{ variantId: variant, quantity: "5" }],
        ...request,
      });
    }),
  );
}

function priced(unitPrice: string, priceListId: string, priceListName: string) {
  return { status: "priced", unitPrice, priceListId, priceListName };
}

beforeEach(async () => {
  world = await createWorld();
  const kilogram = await seedUnit(world.orgA, {
    name: "kg",
    nameKey: "kg",
    quantityDigits: 3,
  });
  const { variantIds } = await seedProduct(
    world.orgA,
    world.inA,
    "Cable",
    [{ code: "A1" }],
    { unitId: kilogram },
  );
  variant = variantIds[0] ?? "";
  group = await seedGroup(world.orgA, "Wholesale", "wholesale");
  customer = await seedCustomer(world.orgA, "Northwind", { groupId: group });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the price from three lists", () => {
  let lists: Record<string, string>;

  beforeEach(async () => {
    lists = {
      Standard: await seedPriceList(world.orgA, "Standard", {
        prices: [[variant, "0", "20.00"]],
      }),
      Spring: await seedPriceList(world.orgA, "Spring", {
        validFrom: "2027-03-01",
        validTo: "2027-03-31",
        prices: [[variant, "0", "18.00"]],
      }),
      Wholesale: await seedPriceList(world.orgA, "Wholesale", {
        forEveryone: false,
        groupIds: [group],
        prices: [
          [variant, "100", "13.50"],
          [variant, "10", "15.00"],
        ],
      }),
    };
  });

  it.each([
    ["nobody", "2027-03-15", "5", "18", "Spring"],
    ["nobody", "2027-04-01", "5", "20", "Standard"],
    ["the customer", "2027-03-15", "100", "13.5", "Wholesale"],
    ["the customer", "2027-03-15", "10", "15", "Wholesale"],
    ["the customer", "2027-03-15", "9.999", "18", "Spring"],
    ["nobody", "2027-02-28", "5", "20", "Standard"],
    ["nobody", "2027-03-01", "5", "18", "Spring"],
    ["nobody", "2027-03-31", "5", "18", "Spring"],
    ["nobody", "2027-03-15", "100", "18", "Spring"],
    ["nobody", "2027-03-15", "0", "18", "Spring"],
    ["the customer", "2027-03-15", "99.999", "15", "Wholesale"],
    ["the customer", "2027-04-01", "9", "20", "Standard"],
  ])(
    "for %s on %s and the quantity %s is %s from %s",
    async (who, day, quantity, unitPrice, name) => {
      expect(
        await pricesFor({
          companyId: who === "nobody" ? null : customer,
          day,
          lines: [{ variantId: variant, quantity }],
        }),
      ).toStrictEqual([priced(unitPrice, lists[name] ?? "", name)]);
    },
  );

  it("is not there in another currency", async () => {
    expect(await pricesFor({ currency: "EUR" })).toStrictEqual([NO_PRICE]);
  });

  it("is counted for each line alone, in the order of the lines", async () => {
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Pipe", [
      { code: "P1" },
    ]);
    const unpriced = variantIds[0] ?? "";

    expect(
      await pricesFor({
        companyId: customer,
        lines: [
          { variantId: unpriced, quantity: "1" },
          { variantId: variant, quantity: "60" },
          { variantId: UNKNOWN_ID, quantity: "1" },
          { variantId: variant, quantity: "60" },
          { variantId: variant, quantity: "1" },
          { variantId: variant, quantity: "120" },
        ],
      }),
    ).toMatchObject([
      NO_PRICE,
      { unitPrice: "15" },
      MISSING,
      { unitPrice: "15" },
      { unitPrice: "18" },
      { unitPrice: "13.5" },
    ]);
  });

  it("is an empty answer without lines", async () => {
    expect(await pricesFor({ lines: [] })).toEqual([]);
  });

  it("is the one for everyone for a customer without a group or of another one", async () => {
    const retail = await seedGroup(world.orgA, "Retail", "retail");
    const lines = [{ variantId: variant, quantity: "100" }];

    for (const fields of [{}, { groupId: retail }]) {
      const companyId = await seedCustomer(world.orgA, "Contoso", fields);
      expect(await pricesFor({ companyId, lines })).toMatchObject([
        { priceListName: "Spring" },
      ]);
    }
  });
});

describe("the list that wins", () => {
  const winner = (name: string) => [{ status: "priced", priceListName: name }];

  it("is the one of the group, also with a higher price and older", async () => {
    await seedPriceList(world.orgA, "For the group", {
      forEveryone: false,
      groupIds: [group],
      prices: [[variant, "0", "90"]],
    });
    await seedPriceList(world.orgA, "For everyone", {
      validFrom: "2027-03-10",
      createdAt: MADE_LATER,
      prices: [[variant, "0", "10"]],
    });

    expect(await pricesFor({ companyId: customer })).toMatchObject(
      winner("For the group"),
    );
    expect(await pricesFor()).toMatchObject(winner("For everyone"));
  });

  it("counts as one of the group when it is for everyone too", async () => {
    await seedPriceList(world.orgA, "For both", {
      groupIds: [group],
      prices: [[variant, "0", "20"]],
    });
    await seedPriceList(world.orgA, "For everyone", {
      validFrom: "2027-03-10",
      prices: [[variant, "0", "10"]],
    });

    expect(await pricesFor({ companyId: customer })).toMatchObject(
      winner("For both"),
    );
    expect(await pricesFor()).toMatchObject(winner("For everyone"));
  });

  it("is the one that began later, and one without a first day is the last", async () => {
    await seedPriceList(world.orgA, "Always", {
      createdAt: MADE_LATER,
      prices: [[variant, "0", "1"]],
    });
    await seedPriceList(world.orgA, "From the tenth", {
      validFrom: "2027-03-10",
      prices: [[variant, "0", "3"]],
    });
    await seedPriceList(world.orgA, "From the first", {
      validFrom: "2027-03-01",
      createdAt: MADE_LATER,
      prices: [[variant, "0", "2"]],
    });

    expect(await pricesFor()).toMatchObject(winner("From the tenth"));
    expect(await pricesFor({ day: "2027-03-09" })).toMatchObject(
      winner("From the first"),
    );
    expect(await pricesFor({ day: "2027-02-28" })).toMatchObject(
      winner("Always"),
    );
  });

  it.each([undefined, "2027-03-01"])(
    "is the one made later when both began on %s",
    async (validFrom) => {
      await seedPriceList(world.orgA, "Made later", {
        validFrom,
        createdAt: MADE_LATER,
        prices: [[variant, "0", "2"]],
      });
      await seedPriceList(world.orgA, "Made first", {
        validFrom,
        prices: [[variant, "0", "1"]],
      });

      expect(await pricesFor()).toMatchObject(winner("Made later"));
    },
  );

  it("is passed over when it has other products only", async () => {
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Pipe", [
      { code: "P1" },
    ]);
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variant, "0", "20"]],
    });
    await seedPriceList(world.orgA, "Pipes", {
      validFrom: "2027-03-01",
      prices: [[variantIds[0] ?? "", "0", "1"]],
    });

    expect(await pricesFor()).toMatchObject(winner("Standard"));
  });

  it("can have a price of zero", async () => {
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variant, "0", "20"]],
    });
    const gift = await seedPriceList(world.orgA, "Gift", {
      validFrom: "2027-03-15",
      validTo: "2027-03-15",
      prices: [[variant, "0", "0"]],
    });

    expect(await pricesFor()).toStrictEqual([priced("0", gift, "Gift")]);
  });
});

describe("a list that gives no price", () => {
  it.each([
    ["is archived", { archivedAt: SAVED_AT }],
    ["is for nobody", { forEveryone: false }],
    ["has ended", { validTo: "2027-03-14" }],
    ["has not begun", { validFrom: "2027-03-16" }],
    ["is in another currency", { currency: "EUR" }],
  ])("%s", async (_name, fields) => {
    await seedPriceList(world.orgA, "Only", {
      ...fields,
      prices: [[variant, "0", "20"]],
    });

    expect(await pricesFor({ companyId: customer })).toStrictEqual([NO_PRICE]);
  });

  it("is for a group when no customer is named", async () => {
    await seedPriceList(world.orgA, "Only", {
      forEveryone: false,
      groupIds: [group],
      prices: [[variant, "0", "20"]],
    });

    expect(await pricesFor()).toStrictEqual([NO_PRICE]);
  });

  it("is for another group of customers, also when its price is the only one", async () => {
    const retail = await seedGroup(world.orgA, "Retail", "retail");
    const ofRetail = await seedCustomer(world.orgA, "Contoso", {
      groupId: retail,
    });
    const ofNoGroup = await seedCustomer(world.orgA, "Fabrikam");
    const only = await seedPriceList(world.orgA, "Only", {
      forEveryone: false,
      groupIds: [group],
      prices: [[variant, "0", "20"]],
    });

    expect(await pricesFor({ companyId: ofRetail })).toStrictEqual([NO_PRICE]);
    expect(await pricesFor({ companyId: ofNoGroup })).toStrictEqual([NO_PRICE]);
    expect(await pricesFor({ companyId: customer })).toStrictEqual([
      priced("20", only, "Only"),
    ]);
  });

  it("is for another group, also when it is newer and cheaper than the own one", async () => {
    const retail = await seedGroup(world.orgA, "Retail", "retail");
    const own = await seedPriceList(world.orgA, "Own", {
      forEveryone: false,
      groupIds: [group],
      prices: [[variant, "10", "20"]],
    });
    await seedPriceList(world.orgA, "Of the others", {
      forEveryone: false,
      groupIds: [retail],
      validFrom: "2027-03-10",
      createdAt: MADE_LATER,
      prices: [[variant, "0", "1"]],
    });
    const ask = (quantity: string) =>
      pricesFor({
        companyId: customer,
        lines: [{ variantId: variant, quantity }],
      });

    expect(await ask("10")).toStrictEqual([priced("20", own, "Own")]);
    expect(await ask("9")).toStrictEqual([NO_PRICE]);
  });

  it("starts from a larger quantity", async () => {
    await seedPriceList(world.orgA, "Only", {
      prices: [[variant, "5.001", "20"]],
    });

    expect(await pricesFor()).toStrictEqual([NO_PRICE]);
  });

  it("belongs to another organization, also with a price of this variant", async () => {
    await seedPriceList(world.orgB, "Foreign", {
      groupIds: [group],
      prices: [[variant, "0", "1"]],
    });

    expect(await pricesFor({ companyId: customer })).toStrictEqual([NO_PRICE]);
  });
});

describe("a product that cannot be chosen", () => {
  it("is not found when it is archived, foreign, unknown or not an id", async () => {
    const cable = await seedProduct(world.orgA, world.inA, "Rope", [
      { code: "R1", name: "10 m", archivedAt: SAVED_AT },
      { code: "R2", name: "20 m" },
    ]);
    const old = await seedProduct(
      world.orgA,
      world.inA,
      "Old",
      [{ code: "O1" }],
      { archivedAt: SAVED_AT },
    );
    const foreign = await seedProduct(world.orgB, world.inB, "Foreign", [
      { code: "F1" },
    ]);
    const ids = [...cable.variantIds, ...old.variantIds, ...foreign.variantIds];
    await seedPriceList(world.orgA, "Standard", {
      prices: ids.map((id) => [id, "0", "20"]),
    });

    expect(
      await pricesFor({
        lines: [...ids, UNKNOWN_ID, "A1", ""].map((variantId) => ({
          variantId,
          quantity: "1",
        })),
      }),
    ).toMatchObject([
      MISSING,
      { status: "priced" },
      MISSING,
      MISSING,
      MISSING,
      MISSING,
      MISSING,
    ]);
  });

  it("has its price again after it comes back from the archive", async () => {
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variant, "0", "20"]],
    });
    const moveProducts = (
      from: Date | null,
      archivedAt: Date | null,
    ): Promise<unknown> =>
      withoutTenantScope("test: the archive", () =>
        prisma.product.updateMany({
          where: { organizationId: world.orgA, archivedAt: from },
          data: { archivedAt },
        }),
      );

    await moveProducts(null, SAVED_AT);
    expect(await pricesFor()).toStrictEqual([MISSING]);

    await moveProducts(SAVED_AT, null);
    expect(await pricesFor()).toMatchObject([{ unitPrice: "20" }]);
  });
});

describe("a question that is refused", () => {
  it.each(["1.0001", "-1", "abc", ""])(
    "has the quantity %j, also when there is no price",
    async (quantity) => {
      await expect(
        pricesFor({ lines: [{ variantId: variant, quantity }] }),
      ).rejects.toMatchObject({
        name: "DomainError",
        code: "catalog.invalid-quantity",
      });
    },
  );

  it("has one line with a quantity that does not fit its own unit", async () => {
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Pipe", [
      { code: "P1" },
    ]);
    const pipe = variantIds[0] ?? "";
    await seedPriceList(world.orgA, "Standard", {
      prices: [
        [variant, "0", "20"],
        [pipe, "0", "30"],
      ],
    });
    const ask = (quantity: string) =>
      pricesFor({
        lines: [
          { variantId: variant, quantity: "1.25" },
          { variantId: pipe, quantity },
        ],
      });

    expect(await ask("1.5")).toMatchObject([
      { unitPrice: "20" },
      { unitPrice: "30" },
    ]);
    await expect(ask("1.25")).rejects.toMatchObject({
      code: "catalog.invalid-quantity",
    });
  });

  it.each([
    ["of another organization", () => seedCustomer(world.orgB, "Foreign")],
    [
      "in the archive",
      () => seedCustomer(world.orgA, "Old", { archivedAt: SAVED_AT }),
    ],
    ["that is unknown", () => UNKNOWN_ID],
    ["that is not an id", () => "northwind"],
  ])("is for a company %s", async (_name, id) => {
    await seedPriceList(world.orgA, "Standard", {
      prices: [[variant, "0", "20"]],
    });
    const companyId = await id();

    await expect(pricesFor({ companyId })).rejects.toMatchObject({
      name: "DomainError",
      code: "contacts.company-not-found",
    });
  });
});

describe("a long document", () => {
  it("with 200 lines asks the database at most three times", async () => {
    const { variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Rope",
      Array.from({ length: 200 }, (_, index) => ({
        code: `R${index}`,
        name: `${index} m`,
      })),
    );
    await seedPriceList(world.orgA, "Standard", {
      prices: variantIds.map((id) => [id, "0", "20"]),
    });
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [group],
      prices: variantIds.map((id) => [id, "10", "15"]),
    });

    const found = await pricesFor({
      companyId: customer,
      lines: variantIds.map((variantId, index) => ({
        variantId,
        quantity: index === 199 ? "10" : "1",
      })),
    });

    expect(seenQueries.length).toBeGreaterThan(0);
    expect(seenQueries.length).toBeLessThanOrEqual(3);
    expect(found).toHaveLength(200);
    expect(found[198]).toMatchObject({ unitPrice: "20" });
    expect(found[199]).toMatchObject({ unitPrice: "15" });
  });
});
