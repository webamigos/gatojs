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
import { saveUnitCommand } from "../services/commands/save-unit-command";
import { deleteUnitCommand } from "../services/commands/delete-unit-command";
import { createProductCommand } from "../services/commands/create-product-command";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { listUnitsQuery } from "../services/queries/list-units-query";
import {
  audits,
  createWorld,
  forgetTraces,
  NOW,
  received,
  recordTraces,
  seedProduct,
  seedSettings,
  seedUnit,
  sentEvents,
  signInAs,
  storedCatalog,
  storedSettings,
  UNIT_IN_USE,
  UNIT_NAME_TAKEN,
  UNIT_NOT_FOUND,
  type World,
} from "./catalog-fixture";

let world: World;
let product: string;

function save(fields: object) {
  return saveUnitCommand({ name: "box", quantityDigits: 0, ...fields });
}

async function shown(id: string) {
  return (await listUnitsQuery()).find((unit) => unit.id === id);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  product = (
    await seedProduct(world.orgA, world.inA, "Cable", [{ code: "A1" }])
  ).id;
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function archiveTheProduct(): Promise<void> {
  await archiveProductCommand({ recordId: product });
  forgetTraces();
}

describe("a new unit", () => {
  it("is saved with a clean name and sends one event without the name", async () => {
    const result = await save({ name: " m² ", quantityDigits: 3 });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    const id = result.data?.id ?? "";
    expect(await shown(id)).toStrictEqual({
      id,
      name: "m²",
      quantityDigits: 3,
      isUsed: false,
    });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.dictionary-changed",
        payload: { kind: "unit", change: "added", id },
      },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "catalog.dictionary-changed",
        entityType: "catalog.unit",
        entityId: id,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        newData: { change: "added" },
      }),
    ]);
  });

  it.each([
    ["pcs", " PCS "],
    ["żyła", "ŻYŁA"],
    ["maß", "MAẞ"],
    ["m\u00f3l", "mo\u0301l"],
  ])("cannot be %j next to %j", async (first, second) => {
    await save({ name: first });
    const before = await storedCatalog();

    expect(await save({ name: second })).toEqual(UNIT_NAME_TAKEN);
    expect(await storedCatalog()).toEqual(before);
  });

  it("can have a name that another organization uses, and one with other letters", async () => {
    await seedUnit(world.orgB, { name: "box", nameKey: "box" });

    expect(await save({ name: "box" })).toMatchObject({ success: true });
    expect(await save({ name: "maß" })).toMatchObject({ success: true });
    expect(await save({ name: "mass" })).toMatchObject({ success: true });
  });

  it("saved twice at the same time exists once", async () => {
    const results = await Promise.all([save({}), save({ name: "BOX" })]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      UNIT_NAME_TAKEN,
    ]);
    expect(received).toHaveLength(1);
  });
});

describe("a changed unit", () => {
  it("gets a new name and more decimals while a product uses it", async () => {
    const id = world.inA.pcs;

    expect(await save({ id, name: "PCS", quantityDigits: 2 })).toEqual({
      success: true,
      data: { id },
    });
    expect(await shown(id)).toMatchObject({ name: "PCS", quantityDigits: 2 });
    expect(await save({ id, name: "piece", quantityDigits: 2 })).toMatchObject({
      success: true,
    });
    expect(await save({ name: "pcs" })).toMatchObject({ success: true });
    expect(sentEvents()[0]).toEqual({
      name: "catalog.dictionary-changed",
      payload: { kind: "unit", change: "changed", id },
    });
  });

  it("cannot take the name of another unit", async () => {
    expect(
      await save({ id: world.inA.pcs, name: "H", quantityDigits: 1 }),
    ).toEqual(UNIT_NAME_TAKEN);
    expect(await shown(world.inA.pcs)).toMatchObject({ name: "pcs" });
  });

  it("keeps its decimals while a product uses it, also an archived one", async () => {
    const lower = { id: world.inA.pcs, name: "piece", quantityDigits: 0 };

    expect(await save(lower)).toEqual(UNIT_IN_USE);
    await archiveTheProduct();
    expect(await save(lower)).toEqual(UNIT_IN_USE);

    expect(await shown(world.inA.pcs)).toMatchObject({
      name: "pcs",
      quantityDigits: 1,
    });
    expect(received).toEqual([]);
  });

  it("can have fewer decimals when nobody uses it", async () => {
    expect(
      await save({ id: world.inA.hour, name: "h", quantityDigits: 1 }),
    ).toMatchObject({ success: true });
    expect(await shown(world.inA.hour)).toMatchObject({ quantityDigits: 1 });
  });
});

describe("a deleted unit", () => {
  it("is gone, is no longer the default and cannot be deleted again", async () => {
    const id = world.inA.hour;
    await seedSettings(world.orgA, {
      defaultUnitId: id,
      defaultTaxRateId: world.inA.standard,
    });

    expect(await deleteUnitCommand({ id })).toEqual({ success: true });
    expect(await shown(id)).toBeUndefined();
    expect(await storedSettings(world.orgA)).toMatchObject({
      currency: "PLN",
      defaultUnitId: null,
      defaultTaxRateId: world.inA.standard,
    });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.dictionary-changed",
        payload: { kind: "unit", change: "deleted", id },
      },
    ]);
    expect(await deleteUnitCommand({ id })).toEqual(UNIT_NOT_FOUND);
  });

  it("cannot be one that a product uses, also an archived one", async () => {
    expect(await deleteUnitCommand({ id: world.inA.pcs })).toEqual(UNIT_IN_USE);
    await archiveTheProduct();
    expect(await deleteUnitCommand({ id: world.inA.pcs })).toEqual(UNIT_IN_USE);

    expect(await shown(world.inA.pcs)).toMatchObject({ name: "pcs" });
    expect(received).toEqual([]);
  });

  it("at the same time as a product starts to use it: one of the two is refused", async () => {
    const [deleted, created] = await Promise.all([
      deleteUnitCommand({ id: world.inA.hour }),
      createProductCommand({
        name: "Work",
        description: "",
        unitId: world.inA.hour,
        taxRateId: world.inA.standard,
        variants: [{ code: "W1", name: "" }],
      }),
    ]);

    expect([deleted.success, created.success].toSorted()).toEqual([
      false,
      true,
    ]);
    expect(deleted.success ? created : deleted).toEqual(
      deleted.success ? UNIT_NOT_FOUND : UNIT_IN_USE,
    );
  });
});

describe("the units of an organization", () => {
  it("are in the order of their names", async () => {
    await seedUnit(world.orgA, { name: "box", nameKey: "box" });

    expect((await listUnitsQuery()).map(({ name }) => name)).toEqual([
      "box",
      "h",
      "pcs",
    ]);
  });

  it("say which one is used, also by an archived product only", async () => {
    await archiveTheProduct();
    await signInAs(world.marek, world.orgA);

    const units = await listUnitsQuery();

    expect(units).toHaveLength(2);
    expect(units).toEqual(
      expect.arrayContaining([
        { id: world.inA.pcs, name: "pcs", quantityDigits: 1, isUsed: true },
        { id: world.inA.hour, name: "h", quantityDigits: 2, isUsed: false },
      ]),
    );
  });
});
