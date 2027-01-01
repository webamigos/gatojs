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

import { prisma } from "@/shared/lib/prisma";
import { listCustomerGroupsQuery } from "../services/queries/list-customer-groups-query";
import { listPricesQuery } from "../services/queries/list-prices-query";
import { listProductPricesQuery } from "../services/queries/list-product-prices-query";
import { previewPriceQuery } from "../services/queries/preview-price-query";
import {
  createWorld,
  SAVED_AT,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;
let cable: string;
let first: string;
let second: string;
let archivedVariant: string;
let work: string;
let list: string;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  const product = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "Z1", name: "10 m" },
    { code: "B2", name: "20 m" },
    { code: "C3", name: "30 m", archivedAt: SAVED_AT },
  ]);
  cable = product.id;
  [first, second, archivedVariant] = product.variantIds as [
    string,
    string,
    string,
  ];
  const service = await seedProduct(
    world.orgA,
    world.inA,
    "Work 100%",
    [{ code: "W1" }],
    { unitId: world.inA.hour },
  );
  work = service.variantIds[0] ?? "";
  const old = await seedProduct(
    world.orgA,
    world.inA,
    "Cable old",
    [{ code: "O1" }],
    { archivedAt: SAVED_AT },
  );
  list = await seedPriceList(world.orgA, "Standard", {
    prices: [
      [first, "100", "13.50"],
      [first, "0", "20.00"],
      [first, "9", "15.00"],
      [archivedVariant, "0", "5"],
      [old.variantIds[0] ?? "", "0", "5"],
    ],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the prices of a list", () => {
  async function codes(input: unknown, priceListId = list): Promise<string[]> {
    return (await listPricesQuery(priceListId, input)).items.map(
      ({ code }) => code,
    );
  }

  it("show every active variant, by product and position, with its steps in order", async () => {
    await seedPriceList(world.orgA, "Spring", { prices: [[second, "0", "9"]] });

    const page = await listPricesQuery(list, {});

    expect(page).toMatchObject({ totalItems: 3, currentPage: 1, pageSize: 50 });
    expect(page.items).toStrictEqual([
      {
        variantId: first,
        code: "Z1",
        name: "Cable, 10 m",
        unitName: "pcs",
        quantityDigits: 1,
        steps: [
          { minQuantity: "0", unitPrice: "20" },
          { minQuantity: "9", unitPrice: "15" },
          { minQuantity: "100", unitPrice: "13.5" },
        ],
      },
      {
        variantId: second,
        code: "B2",
        name: "Cable, 20 m",
        unitName: "pcs",
        quantityDigits: 1,
        steps: [],
      },
      {
        variantId: work,
        code: "W1",
        name: "Work 100%",
        unitName: "h",
        quantityDigits: 2,
        steps: [],
      },
    ]);
  });

  it.each([
    ["the code", "z1", ["Z1"]],
    ["the name of the variant", "20 M", ["B2"]],
    ["the name of the product", "CABLE", ["Z1", "B2"]],
    ["a percent sign as text", "0%", ["W1"]],
    ["an archived variant", "C3", []],
    ["an archived product", "O1", []],
  ])("are searched by %s", async (_name, search, found) => {
    const page = await listPricesQuery(list, { search });

    expect(page.items.map(({ code }) => code)).toEqual(found);
    expect(page.totalItems).toBe(found.length);
  });

  it("can be narrowed to variants without a price in this list", async () => {
    const spring = await seedPriceList(world.orgA, "Spring", {
      prices: [[second, "0", "9"]],
    });

    expect(await codes({ missing: "true" })).toEqual(["B2", "W1"]);
    expect(await codes({ missing: "true" }, spring)).toEqual(["Z1", "W1"]);
    expect(await codes({ missing: "true", search: "cable" })).toEqual(["B2"]);
    expect(await listPricesQuery(list, { missing: "true" })).toMatchObject({
      totalItems: 2,
    });
  });

  it("can start from the last product", async () => {
    expect((await codes({ sortDir: "desc" }))[0]).toBe("W1");
  });

  it("have each variant on one page", async () => {
    const { variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Rope",
      Array.from({ length: 30 }, (_, index) => ({
        code: `R${index}`,
        name: `${index} m`,
      })),
    );
    const input = { search: "rope", pageSize: "25" };

    const start = await listPricesQuery(list, input);
    const end = await listPricesQuery(list, { ...input, page: "2" });

    expect(start).toMatchObject({ totalItems: 30, totalPages: 2 });
    expect(
      [...start.items, ...end.items].map(({ variantId }) => variantId),
    ).toEqual(variantIds);
  });

  it("have nothing of another organization", async () => {
    const pipe = await seedProduct(world.orgB, world.inB, "Pipe", [
      { code: "P1" },
    ]);
    const foreign = await seedPriceList(world.orgB, "Foreign", {
      prices: [
        [pipe.variantIds[0] ?? "", "0", "7"],
        [first, "0", "1"],
      ],
    });

    expect(await codes({ search: "pipe" })).toEqual([]);
    const page = await listPricesQuery(foreign, {});
    expect(page.items.flatMap(({ steps }) => steps)).toEqual([]);

    await signInAs(world.celina, world.orgB);
    expect(await listPricesQuery(foreign, {})).toMatchObject({
      totalItems: 1,
      items: [{ code: "P1", steps: [{ minQuantity: "0", unitPrice: "7" }] }],
    });
  });
});

describe("the prices of a product", () => {
  it("are in every active list that has it, with its steps in order", async () => {
    const spring = await seedPriceList(world.orgA, "Spring", {
      currency: "EUR",
      prices: [
        [second, "0", "9"],
        [first, "0", "8.50"],
        [work, "0", "100"],
      ],
    });
    await seedPriceList(world.orgA, "Only work", {
      prices: [[work, "0", "1"]],
    });
    await seedPriceList(world.orgA, "Empty");
    await seedPriceList(world.orgA, "Former", {
      archivedAt: SAVED_AT,
      prices: [[first, "0", "1"]],
    });
    await seedPriceList(world.orgB, "Foreign", { prices: [[first, "0", "1"]] });

    const found = await listProductPricesQuery(cable);

    expect(found).toHaveLength(2);
    expect(found).toContainEqual({
      priceListId: spring,
      priceListName: "Spring",
      currency: "EUR",
      variants: [
        {
          code: "Z1",
          name: "10 m",
          steps: [{ minQuantity: "0", unitPrice: "8.5" }],
        },
        {
          code: "B2",
          name: "20 m",
          steps: [{ minQuantity: "0", unitPrice: "9" }],
        },
      ],
    });
    const standard = found.find(({ priceListId }) => priceListId === list);
    expect(standard).toMatchObject({
      priceListName: "Standard",
      currency: "PLN",
    });
    expect(standard?.variants).toContainEqual({
      code: "Z1",
      name: "10 m",
      steps: [
        { minQuantity: "0", unitPrice: "20" },
        { minQuantity: "9", unitPrice: "15" },
        { minQuantity: "100", unitPrice: "13.5" },
      ],
    });
    expect(standard?.variants.map(({ code }) => code)).not.toContain("C3");
  });

  it("have no name for the only variant", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Pipe",
      [{ code: "P1" }],
    );
    await seedPriceList(world.orgA, "Spring", {
      prices: [[variantIds[0] ?? "", "0", "3"]],
    });

    expect(await listProductPricesQuery(id)).toMatchObject([
      { variants: [{ code: "P1", name: null }] },
    ]);
  });

  it("are none for a product that is foreign, unknown or not an id", async () => {
    const foreign = await seedProduct(world.orgB, world.inB, "Pipe", [
      { code: "P1" },
    ]);
    await seedPriceList(world.orgB, "Foreign", {
      prices: [[foreign.variantIds[0] ?? "", "0", "1"]],
    });

    for (const id of [foreign.id, UNKNOWN_ID, "cable"]) {
      expect(await listProductPricesQuery(id)).toEqual([]);
    }
  });
});

describe("the check of a price", () => {
  function preview(fields: object = {}) {
    return previewPriceQuery({
      companyId: null,
      currency: "PLN",
      day: "2027-03-15",
      variantId: first,
      quantity: "9.0",
      ...fields,
    });
  }

  it("gives one price for the customer, the day and the quantity", async () => {
    const group = await seedGroup(world.orgA, "Wholesale", "wholesale");
    const companyId = await seedCustomer(world.orgA, "Northwind", {
      groupId: group,
    });
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [group],
      validTo: "2027-03-15",
      prices: [[first, "0", "12"]],
    });

    expect(await preview()).toStrictEqual({
      status: "priced",
      unitPrice: "15",
      priceListId: list,
      priceListName: "Standard",
    });
    expect(await preview({ companyId })).toMatchObject({ unitPrice: "12" });
    expect(await preview({ companyId, day: "2027-03-16" })).toMatchObject({
      unitPrice: "15",
    });
    expect(await preview({ quantity: "1" })).toMatchObject({ unitPrice: "20" });
  });

  it("says that there is no price or no product", async () => {
    const foreign = await seedProduct(world.orgB, world.inB, "Pipe", [
      { code: "P1" },
    ]);

    expect(await preview({ currency: "EUR" })).toStrictEqual({
      status: "no-price",
    });
    expect(await preview({ variantId: second })).toStrictEqual({
      status: "no-price",
    });
    for (const variantId of [
      archivedVariant,
      foreign.variantIds[0],
      UNKNOWN_ID,
    ]) {
      expect(await preview({ variantId })).toStrictEqual({
        status: "not-found",
      });
    }
  });

  it("refuses a quantity that does not fit the unit", async () => {
    await expect(preview({ quantity: "1.25" })).rejects.toMatchObject({
      name: "DomainError",
      code: "catalog.invalid-quantity",
    });
  });

  it("refuses a company of another organization", async () => {
    const companyId = await seedCustomer(world.orgB, "Foreign");

    await expect(preview({ companyId })).rejects.toMatchObject({
      name: "DomainError",
      code: "contacts.company-not-found",
    });
  });

  it.each([
    { variantId: "A1" },
    { companyId: "northwind" },
    { day: "2027-02-29" },
    { currency: "XQQ" },
  ])("refuses the question with %j", async (fields) => {
    await expect(preview(fields)).rejects.toMatchObject({
      name: "DomainError",
      code: "core.invalid-input",
    });
  });
});

describe("the groups to choose", () => {
  it("are those of the organization by name", async () => {
    const wholesale = await seedGroup(world.orgA, "Wholesale", "wholesale");
    const retail = await seedGroup(world.orgA, "retail", "retail");
    await seedGroup(world.orgB, "Foreign", "foreign");
    await signInAs(world.olga, world.orgA);

    expect(await listCustomerGroupsQuery()).toStrictEqual([
      { value: retail, label: "retail" },
      { value: wholesale, label: "Wholesale" },
    ]);
  });
});
