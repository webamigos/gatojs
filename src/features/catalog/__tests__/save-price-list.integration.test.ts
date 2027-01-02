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

import { deleteGroupCommand } from "@/features/contacts/services/commands/delete-group-command";
import { prisma } from "@/shared/lib/prisma";
import { savePriceListCommand } from "../services/commands/save-price-list-command";
import {
  audits,
  createWorld,
  CURRENCY_LOCKED,
  forgetTraces,
  GROUP_NOT_FOUND,
  INVALID_INPUT,
  INVALID_PERIOD,
  NEW_VERSION,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedGroup,
  seedPriceList,
  seedProduct,
  signInAs,
  storedCatalog,
  storedGroupIds,
  storedPriceList,
  storedPrices,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;
let wholesale: string;
let retail: string;
let foreignGroup: string;
let variant: string;

const VALUES = {
  name: "Spring",
  currency: "PLN",
  forEveryone: false,
  validFrom: "2027-03-01",
  validTo: "2027-03-31",
};

function add(fields: object = {}) {
  return savePriceListCommand({ ...VALUES, groupIds: [], ...fields });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  wholesale = await seedGroup(world.orgA, "Wholesale", "wholesale");
  retail = await seedGroup(world.orgA, "Retail", "retail");
  foreignGroup = await seedGroup(world.orgB, "Wholesale", "wholesale");
  const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  variant = variantIds[0] ?? "";
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectRefused(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedCatalog();
  expect(await attempt()).toEqual(refusal);
  expect(await storedCatalog()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

function changedFields(): string[][] {
  return received.map(({ payload }) =>
    (payload as { changedFields: string[] }).changedFields.toSorted(),
  );
}

describe("a new price list", () => {
  it("is saved with its groups and its days", async () => {
    const result = await add({
      name: " Spring ",
      groupIds: [wholesale, retail],
    });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    const id = result.data?.id ?? "";
    expect(await storedPriceList(id)).toMatchObject({
      organizationId: world.orgA,
      name: "Spring",
      currency: "PLN",
      forEveryone: false,
      validFrom: new Date("2027-03-01T00:00:00.000Z"),
      validTo: new Date("2027-03-31T00:00:00.000Z"),
      archivedAt: null,
    });
    expect(await storedGroupIds(id)).toEqual([wholesale, retail].toSorted());
    expect(await storedPrices(id)).toEqual([]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "catalog.price-list-saved",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: {
          priceListId: id,
          change: "added",
          changedFields: expect.any(Array),
        },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "catalog.price-list-saved",
        entityType: "catalog.price-list",
        entityId: id,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        newData: { change: "added", changedFields: expect.any(Array) },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/Spring/);
  });

  it("can be for everyone, without days and groups", async () => {
    const result = await add({
      forEveryone: true,
      validFrom: null,
      validTo: null,
    });

    expect(result).toMatchObject({ success: true });
    expect(await storedPriceList(result.data?.id ?? "")).toMatchObject({
      forEveryone: true,
      validFrom: null,
      validTo: null,
    });
  });

  it("can be for nobody, and can have the name of another one", async () => {
    expect(await add()).toMatchObject({ success: true });
    expect(await add()).toMatchObject({ success: true });
    expect((await storedCatalog(world.orgA)).priceLists).toHaveLength(2);
  });

  it.each([
    { validFrom: "2027-03-31" },
    { validFrom: null },
    { validTo: null },
    { validFrom: "2027-12-31", validTo: "2028-01-01" },
  ])("can have the days %j", async (days) => {
    expect(await add(days)).toMatchObject({ success: true });
  });

  it("cannot end before it begins", async () => {
    await expectRefused(() => add({ validTo: "2027-02-28" }), INVALID_PERIOD);
  });

  it.each([
    ["another organization", () => foreignGroup],
    ["nobody", () => UNKNOWN_ID],
  ])("cannot have a group of %s next to its own", async (_name, group) => {
    await expectRefused(
      () => add({ groupIds: [wholesale, group()] }),
      GROUP_NOT_FOUND,
    );
  });

  it.each([{ currency: "XQQ" }, { name: " " }, { validFrom: "2027-02-29" }])(
    "cannot have %j",
    async (fields) => {
      await expectRefused(() => add(fields), INVALID_INPUT);
    },
  );
});

describe("a changed price list", () => {
  let list: string;

  function change(fields: object = {}) {
    return add({
      id: list,
      version: SAVED_VERSION,
      groupIds: [wholesale],
      ...fields,
    });
  }

  beforeEach(async () => {
    list = await seedPriceList(world.orgA, "Spring", {
      forEveryone: false,
      groupIds: [wholesale],
      validFrom: "2027-03-01",
      validTo: "2027-03-31",
      prices: [[variant, "0", "20"]],
    });
  });

  it("is saved whole and keeps its prices and the moment it was made", async () => {
    const other = await seedPriceList(world.orgA, "Other", {
      groupIds: [wholesale],
    });

    expect(
      await change({
        name: "Summer",
        forEveryone: true,
        groupIds: [retail],
        validFrom: "2027-06-01",
        validTo: null,
      }),
    ).toEqual({ success: true, data: { id: list } });

    expect(await storedPriceList(list)).toMatchObject({
      name: "Summer",
      currency: "PLN",
      forEveryone: true,
      validFrom: new Date("2027-06-01T00:00:00.000Z"),
      validTo: null,
      createdAt: SAVED_AT,
      updatedAt: NOW,
    });
    expect(await storedGroupIds(list)).toEqual([retail]);
    expect(await storedPrices(list)).toEqual([[variant, "0", "20"]]);
    expect(await storedPriceList(other)).toMatchObject({
      name: "Other",
      updatedAt: SAVED_AT,
    });
    expect(await storedGroupIds(other)).toEqual([wholesale]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "catalog.price-list-saved",
        payload: {
          priceListId: list,
          change: "changed",
          changedFields: expect.any(Array),
        },
      }),
    ]);
    expect(changedFields()).toEqual([
      ["forEveryone", "groupIds", "name", "validFrom", "validTo"],
    ]);
    expect(audits).toMatchObject([
      { action: "catalog.price-list-saved", entityId: list },
    ]);
  });

  it("moves its version also when only its groups changed", async () => {
    expect(await change({ groupIds: [retail, wholesale] })).toMatchObject({
      success: true,
    });

    expect(await storedGroupIds(list)).toEqual([wholesale, retail].toSorted());
    expect(await storedPriceList(list)).toMatchObject({ updatedAt: NOW });
    expect(changedFields()).toEqual([["groupIds"]]);

    expect(await change({ version: NEW_VERSION, groupIds: [] })).toMatchObject({
      success: true,
    });
    expect(await storedGroupIds(list)).toEqual([]);
  });

  it("without a change keeps its version and sends nothing", async () => {
    await expectRefused(() => change({ name: " Spring " }), {
      success: true,
      data: { id: list },
    });
  });

  it("cannot end before it begins", async () => {
    await expectRefused(
      () => change({ validFrom: "2027-04-01" }),
      INVALID_PERIOD,
    );
  });

  it("cannot have another currency while it has prices", async () => {
    await expectRefused(
      () => change({ name: "Summer", currency: "EUR" }),
      CURRENCY_LOCKED,
    );
  });

  it("can have another currency when it has no prices", async () => {
    const empty = await seedPriceList(world.orgA, "Empty", {
      forEveryone: false,
    });

    expect(
      await change({
        id: empty,
        name: "Empty",
        groupIds: [],
        currency: "EUR",
        validFrom: null,
        validTo: null,
      }),
    ).toMatchObject({ success: true });
    expect(await storedPriceList(empty)).toMatchObject({ currency: "EUR" });
    expect(changedFields()).toEqual([["currency"]]);
  });

  it.each([
    ["another organization", () => foreignGroup],
    ["nobody", () => UNKNOWN_ID],
  ])("cannot take a group of %s", async (_name, group) => {
    await expectRefused(
      () => change({ name: "Summer", groupIds: [wholesale, group()] }),
      GROUP_NOT_FOUND,
    );
  });

  it.each([
    ["an id without a version", { version: undefined }],
    ["a version without an id", { id: undefined }],
  ])("is not saved, also not as a new one, with %s", async (_name, fields) => {
    await expectRefused(
      () => change({ name: "Summer", ...fields }),
      INVALID_INPUT,
    );
  });

  it("is refused when another person saved it first", async () => {
    expect(await change({ name: "Summer" })).toMatchObject({ success: true });
    expect(await change({ name: "Autumn" })).toEqual(RECORD_CHANGED);

    expect(await storedPriceList(list)).toMatchObject({ name: "Summer" });
    expect(received).toHaveLength(1);
  });

  it("is refused with an old version also when nothing would change", async () => {
    await expectRefused(
      () => change({ version: "2027-03-01T08:59:59.999Z" }),
      RECORD_CHANGED,
    );
  });

  it("saved by two people at the same time is saved once", async () => {
    const results = await Promise.all([
      change({ name: "Summer" }),
      change({ name: "Autumn" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(received).toHaveLength(1);
  });

  it("is not found when it is archived or unknown", async () => {
    const archived = await seedPriceList(world.orgA, "Former", {
      archivedAt: SAVED_AT,
    });

    for (const id of [archived, UNKNOWN_ID]) {
      await expectRefused(() => change({ id, name: "Summer" }), NOT_FOUND);
    }
  });

  it("keeps its group from being deleted", async () => {
    await expectRefused(() => deleteGroupCommand({ id: wholesale }), {
      success: false,
      code: "contacts.group-in-use",
      error: expect.any(String),
    });
    expect(await storedGroupIds(list)).toEqual([wholesale]);
  });
});
