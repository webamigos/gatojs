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
import { createOrganization } from "@/test/integration/database";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { archiveTaxRateCommand } from "../services/commands/archive-tax-rate-command";
import { createProductCommand } from "../services/commands/create-product-command";
import { listUnitsQuery } from "../services/queries/list-units-query";
import { listTaxRatesQuery } from "../services/queries/list-tax-rates-query";
import {
  ALREADY_ARCHIVED,
  audits,
  createWorld,
  forgetTraces,
  HIGH_ID,
  INVALID_INPUT,
  LOW_ID,
  MIDDLE_ID,
  NOW,
  received,
  recordTraces,
  SAVED_AT,
  seedProduct,
  seedSettings,
  seedTaxRate,
  sentEvents,
  signInAs,
  storedCatalog,
  storedSettings,
  TAX_RATE_IN_USE,
  TAX_RATE_NOT_FOUND,
  type World,
} from "./catalog-fixture";

let world: World;

function save(fields: object) {
  return saveTaxRateCommand({ name: "Exempt", ...fields });
}

async function shown(id: string) {
  return (await listTaxRatesQuery()).find((rate) => rate.id === id);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a new tax rate", () => {
  it.each([
    ["23.00", "23"],
    ["8.50", "8.5"],
    ["0", "0"],
    ["100", "100"],
  ])("with %s percent is shown as %s", async (percent, text) => {
    const result = await save({ name: " Rate ", percent });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    const id = result.data?.id ?? "";
    expect(await shown(id)).toStrictEqual({ id, name: "Rate", percent: text });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.dictionary-changed",
        payload: { kind: "tax-rate", change: "added", id },
      },
    ]);
  });

  it("can have the name of another one", async () => {
    expect(await save({ name: "Standard", percent: "24" })).toMatchObject({
      success: true,
    });
    expect(
      (await listTaxRatesQuery()).filter(({ name }) => name === "Standard"),
    ).toHaveLength(2);
  });

  it.each([undefined, "", "-1", "100.01", "8.555", "23%"])(
    "needs a right percent, and %j is none",
    async (percent) => {
      const before = await storedCatalog();

      expect(await save({ percent })).toEqual(INVALID_INPUT);
      expect(await storedCatalog()).toEqual(before);
    },
  );
});

describe("a changed tax rate", () => {
  it("gets a new name and keeps its percent", async () => {
    const id = world.inA.reduced;

    expect(await save({ id, name: "Lower" })).toEqual({
      success: true,
      data: { id },
    });
    expect(await shown(id)).toEqual({ id, name: "Lower", percent: "8.5" });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.dictionary-changed",
        payload: { kind: "tax-rate", change: "changed", id },
      },
    ]);
  });

  it.each(["9", "8.5"])(
    "cannot be sent with the percent %s",
    async (percent) => {
      const id = world.inA.reduced;

      expect(await save({ id, name: "Lower", percent })).toEqual(INVALID_INPUT);
      expect(await shown(id)).toEqual({ id, name: "Reduced", percent: "8.5" });
      expect(received).toEqual([]);
    },
  );
});

describe("an archived tax rate", () => {
  it("cannot get a new name", async () => {
    const id = await seedTaxRate(world.orgA, "Old", "22", {
      archivedAt: SAVED_AT,
    });
    const before = await storedCatalog();

    expect(await save({ id, name: "Older" })).toEqual(TAX_RATE_NOT_FOUND);
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
  });

  it("leaves the list and the settings, and its event is a change of the dictionary", async () => {
    const id = world.inA.reduced;
    await seedSettings(world.orgA, {
      defaultTaxRateId: id,
      defaultUnitId: world.inA.pcs,
    });

    expect(await archiveTaxRateCommand({ recordId: id })).toEqual({
      success: true,
      data: { recordId: id },
    });
    expect(await shown(id)).toBeUndefined();
    expect(await storedSettings(world.orgA)).toMatchObject({
      defaultTaxRateId: null,
      defaultUnitId: world.inA.pcs,
    });
    expect((await storedCatalog(world.orgA)).taxRates).toContainEqual(
      expect.objectContaining({
        id,
        archivedAt: NOW,
        archivedById: world.olga.id,
      }),
    );
    expect(sentEvents()).toEqual([
      {
        name: "catalog.dictionary-changed",
        payload: { kind: "tax-rate", change: "archived", id },
      },
    ]);
    expect(audits).toContainEqual(
      expect.objectContaining({
        action: "record.archived",
        entityType: "catalog.tax-rate",
        entityId: id,
      }),
    );
    expect(await archiveTaxRateCommand({ recordId: id })).toEqual(
      ALREADY_ARCHIVED,
    );
  });

  it("does not clear another default", async () => {
    await seedSettings(world.orgA, { defaultTaxRateId: world.inA.standard });

    expect(
      await archiveTaxRateCommand({ recordId: world.inA.reduced }),
    ).toMatchObject({ success: true });

    expect(await storedSettings(world.orgA)).toMatchObject({
      defaultTaxRateId: world.inA.standard,
      updatedAt: SAVED_AT,
    });
  });

  it("cannot be one that an active product uses, and nothing is changed", async () => {
    await seedProduct(world.orgA, world.inA, "Cable", [{ code: "A1" }]);
    await seedSettings(world.orgA, { defaultTaxRateId: world.inA.standard });
    const before = await storedCatalog();

    expect(
      await archiveTaxRateCommand({ recordId: world.inA.standard }),
    ).toEqual(TAX_RATE_IN_USE);
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("can be one that only an archived product uses", async () => {
    await seedProduct(world.orgA, world.inA, "Old", [{ code: "A1" }], {
      archivedAt: SAVED_AT,
    });

    expect(
      await archiveTaxRateCommand({ recordId: world.inA.standard }),
    ).toMatchObject({ success: true });
  });

  it("at the same time as a product starts to use it: one of the two is refused", async () => {
    const [archived, created] = await Promise.all([
      archiveTaxRateCommand({ recordId: world.inA.reduced }),
      createProductCommand({
        name: "Work",
        description: "",
        unitId: world.inA.hour,
        taxRateId: world.inA.reduced,
        variants: [{ code: "W1", name: "" }],
      }),
    ]);

    expect([archived.success, created.success].toSorted()).toEqual([
      false,
      true,
    ]);
    expect(archived.success ? created : archived).toEqual(
      archived.success ? TAX_RATE_NOT_FOUND : TAX_RATE_IN_USE,
    );
  });
});

describe("the tax rates of an organization", () => {
  it("start with the highest percent", async () => {
    await seedTaxRate(world.orgA, "Zero", "0");
    await seedTaxRate(world.orgA, "Middle", "10");
    await seedTaxRate(world.orgA, "Top", "100");

    expect((await listTaxRatesQuery()).map(({ percent }) => percent)).toEqual([
      "100",
      "23",
      "10",
      "8.5",
      "0",
    ]);
  });

  it("with one percent are in the order of their names and ids", async () => {
    await seedTaxRate(world.orgA, "Top", "100", { id: LOW_ID });
    await seedTaxRate(world.orgA, "Full", "100", { id: HIGH_ID });
    await seedTaxRate(world.orgA, "Full", "100", { id: MIDDLE_ID });

    expect((await listTaxRatesQuery()).map(({ id }) => id)).toEqual([
      MIDDLE_ID,
      HIGH_ID,
      LOW_ID,
      world.inA.standard,
      world.inA.reduced,
    ]);
  });

  it("are its own active ones, and a new organization has none", async () => {
    await seedTaxRate(world.orgA, "Old", "22", { archivedAt: SAVED_AT });
    const { id: fresh } = await createOrganization({
      name: "Org C",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [{ userId: world.celina.id, role: "owner" }],
    });

    const rates = await listTaxRatesQuery();

    expect(rates).toHaveLength(2);
    expect(rates).toEqual(
      expect.arrayContaining([
        { id: world.inA.standard, name: "Standard", percent: "23" },
        { id: world.inA.reduced, name: "Reduced", percent: "8.5" },
      ]),
    );
    await signInAs(world.celina, fresh);
    expect(await listTaxRatesQuery()).toEqual([]);
    expect(await listUnitsQuery()).toEqual([]);
  });
});
