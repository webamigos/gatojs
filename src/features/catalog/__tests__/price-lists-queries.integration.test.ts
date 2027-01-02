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
import type { PriceListRow } from "../contracts/price.types";
import { getPriceListQuery } from "../services/queries/get-price-list-query";
import { listPriceListsQuery } from "../services/queries/list-price-lists-query";
import {
  createWorld,
  NOW,
  SAVED_AT,
  SAVED_VERSION,
  seedGroup,
  seedPriceList,
  seedProduct,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

const LAST_EVENING = new Date("2027-03-31T21:30:00.000Z");
const AFTER_MIDNIGHT = new Date("2027-03-31T22:30:00.000Z");

let world: World;
let wholesale: string;
let retail: string;

async function rows(input: unknown = {}): Promise<PriceListRow[]> {
  return (await listPriceListsQuery(input)).items;
}

async function names(input: unknown): Promise<string[]> {
  return (await rows(input)).map(({ name }) => name);
}

async function states(): Promise<string[]> {
  return (await rows()).map(({ name, state }) => `${name}: ${state}`);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  wholesale = await seedGroup(world.orgA, "Wholesale", "wholesale");
  retail = await seedGroup(world.orgA, "Retail", "retail");
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of price lists", () => {
  it("shows the active ones of the organization by name", async () => {
    const spring = await seedPriceList(world.orgA, "Spring", {
      currency: "EUR",
      forEveryone: false,
      groupIds: [wholesale, retail],
      validFrom: "2027-03-01",
      validTo: "2027-03-31",
    });
    const always = await seedPriceList(world.orgA, "Always");
    await seedPriceList(world.orgA, "Former", { archivedAt: SAVED_AT });
    await seedPriceList(world.orgB, "Foreign");

    const page = await listPriceListsQuery({});

    expect(page).toMatchObject({ totalItems: 2, currentPage: 1, pageSize: 50 });
    expect(
      page.items.map((list) => ({
        ...list,
        groupNames: list.groupNames.toSorted(),
      })),
    ).toStrictEqual([
      {
        id: always,
        name: "Always",
        currency: "PLN",
        forEveryone: true,
        groupNames: [],
        validFrom: null,
        validTo: null,
        state: "valid",
      },
      {
        id: spring,
        name: "Spring",
        currency: "EUR",
        forEveryone: false,
        groupNames: ["Retail", "Wholesale"],
        validFrom: "2027-03-01",
        validTo: "2027-03-31",
        state: "valid",
      },
    ]);
    expect(await names({ sortDir: "desc" })).toEqual(["Spring", "Always"]);
    expect(await rows({ archived: "true" })).toMatchObject([
      { name: "Former" },
    ]);
  });

  it("shows only its own lists to another organization, also in service mode", async () => {
    await seedPriceList(world.orgA, "Spring");
    await seedPriceList(world.orgB, "Foreign");
    await seedPriceList(world.orgB, "Foreign former", { archivedAt: SAVED_AT });

    await signInAs(world.support, world.orgB);

    expect(await names({})).toEqual(["Foreign"]);
    expect(await names({ archived: "true" })).toEqual(["Foreign former"]);
  });

  it.each([
    ["SPRING", ["Spring 100%", "Spring 1000"]],
    ["100%", ["Spring 100%"]],
    ["former", []],
    ["foreign", []],
  ])("is searched by the name %j", async (search, found) => {
    await seedPriceList(world.orgA, "Spring 100%");
    await seedPriceList(world.orgA, "Spring 1000");
    await seedPriceList(world.orgA, "Summer");
    await seedPriceList(world.orgA, "Former", { archivedAt: SAVED_AT });
    await seedPriceList(world.orgB, "Foreign");

    const page = await listPriceListsQuery({ search });

    expect(page.items.map(({ name }) => name).toSorted()).toEqual(found);
    expect(page.totalItems).toBe(found.length);
  });

  it("changes the state at midnight in the time zone of the organization", async () => {
    await prisma.organization.update({
      where: { id: world.orgA },
      data: { timezone: "Europe/Warsaw" },
    });
    await seedPriceList(world.orgA, "April", { validFrom: "2027-04-01" });
    await seedPriceList(world.orgA, "March", { validTo: "2027-03-31" });

    vi.setSystemTime(LAST_EVENING);
    expect(await states()).toEqual(["April: future", "March: valid"]);

    vi.setSystemTime(AFTER_MIDNIGHT);
    expect(await states()).toEqual(["April: valid", "March: ended"]);
  });

  it("keeps lists of one name on one page each", async () => {
    const ids: string[] = [];
    for (let made = 0; made < 30; made += 1) {
      ids.push(await seedPriceList(world.orgA, "Twin"));
    }
    const input = { search: "twin", pageSize: "25" };

    const first = await listPriceListsQuery(input);
    const second = await listPriceListsQuery({ ...input, page: "2" });

    expect(first).toMatchObject({ totalItems: 30, totalPages: 2 });
    expect(second.items).toHaveLength(5);
    expect(
      [...first.items, ...second.items].map(({ id }) => id).toSorted(),
    ).toEqual(ids.toSorted());
  });
});

describe("one price list", () => {
  it("has everything that its page shows", async () => {
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1" },
    ]);
    const list = await seedPriceList(world.orgA, "Spring", {
      forEveryone: false,
      groupIds: [wholesale],
      validFrom: "2027-03-01",
      validTo: "2027-03-31",
      prices: [[variantIds[0] ?? "", "0", "20"]],
    });

    expect(await getPriceListQuery(list)).toStrictEqual({
      id: list,
      version: SAVED_VERSION,
      name: "Spring",
      currency: "PLN",
      forEveryone: false,
      groups: [{ id: wholesale, name: "Wholesale" }],
      validFrom: "2027-03-01",
      validTo: "2027-03-31",
      hasPrices: true,
      archivedAt: null,
      sameStart: [],
    });
  });

  it("can be without prices, days and groups, and can be archived", async () => {
    const list = await seedPriceList(world.orgA, "Former", {
      archivedAt: SAVED_AT,
    });

    expect(await getPriceListQuery(list)).toMatchObject({
      name: "Former",
      forEveryone: true,
      groups: [],
      validFrom: null,
      validTo: null,
      hasPrices: false,
      archivedAt: SAVED_AT,
    });
  });

  it("is not there when it is foreign, unknown or not an id", async () => {
    const foreign = await seedPriceList(world.orgB, "Foreign");

    for (const id of [foreign, UNKNOWN_ID, "spring"]) {
      expect(await getPriceListQuery(id)).toBeNull();
    }
  });
});

describe("the lists that begin on the same day", () => {
  const MARCH = { validFrom: "2027-03-01" };

  async function sameStart(id: string): Promise<string[]> {
    const list = await getPriceListQuery(id);
    return (list?.sameStart ?? []).map(({ name }) => name).toSorted();
  }

  it("are the other active ones in this currency for everyone", async () => {
    const list = await seedPriceList(world.orgA, "Spring", MARCH);
    const twin = await seedPriceList(world.orgA, "Twin", {
      ...MARCH,
      groupIds: [wholesale],
      validTo: "2027-03-31",
    });
    await seedPriceList(world.orgA, "Euro", { ...MARCH, currency: "EUR" });
    await seedPriceList(world.orgA, "Next day", { validFrom: "2027-03-02" });
    await seedPriceList(world.orgA, "Always");
    await seedPriceList(world.orgA, "Former", {
      ...MARCH,
      archivedAt: SAVED_AT,
    });
    await seedPriceList(world.orgA, "For a group", {
      ...MARCH,
      forEveryone: false,
      groupIds: [retail],
    });
    await seedPriceList(world.orgA, "For nobody", {
      ...MARCH,
      forEveryone: false,
    });
    await seedPriceList(world.orgB, "Foreign", MARCH);

    expect((await getPriceListQuery(list))?.sameStart).toStrictEqual([
      { id: twin, name: "Twin" },
    ]);
  });

  it("are the other ones with a shared group", async () => {
    const ofGroups = (...groupIds: string[]) => ({
      ...MARCH,
      forEveryone: false,
      groupIds,
    });
    const both = await seedPriceList(
      world.orgA,
      "Both",
      ofGroups(wholesale, retail),
    );
    const first = await seedPriceList(
      world.orgA,
      "Wholesale",
      ofGroups(wholesale),
    );
    await seedPriceList(world.orgA, "Retail", ofGroups(retail));
    await seedPriceList(world.orgA, "Everyone", MARCH);

    expect(await sameStart(both)).toEqual(["Retail", "Wholesale"]);
    expect(await sameStart(first)).toEqual(["Both"]);
  });

  it("can both be without a first day", async () => {
    const list = await seedPriceList(world.orgA, "Always");
    await seedPriceList(world.orgA, "Always too");
    await seedPriceList(world.orgA, "Spring", MARCH);

    expect(await sameStart(list)).toEqual(["Always too"]);
  });

  it("are none for two lists for nobody", async () => {
    const list = await seedPriceList(world.orgA, "One", { forEveryone: false });
    await seedPriceList(world.orgA, "Two", { forEveryone: false });

    expect(await sameStart(list)).toEqual([]);
  });
});
