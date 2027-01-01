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
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import {
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NEW_VERSION,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedSettings,
  seedTaxRate,
  sentEvents,
  signInAs,
  storedSettings,
  TAX_RATE_NOT_FOUND,
  UNIT_NOT_FOUND,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;

function save(fields: object = {}) {
  return updateSettingsCommand({
    version: SAVED_VERSION,
    currency: "PLN",
    defaultTaxRateId: world.inA.standard,
    defaultUnitId: world.inA.pcs,
    ...fields,
  });
}

function seed(): Promise<void> {
  return seedSettings(world.orgA, {
    defaultTaxRateId: world.inA.standard,
    defaultUnitId: world.inA.pcs,
    defaultMinMarginPercent: "12.5",
  });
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

describe("the settings before the first save", () => {
  it("are empty", async () => {
    expect(await getSettingsQuery()).toStrictEqual({
      version: null,
      currency: null,
      defaultTaxRateId: null,
      defaultUnitId: null,
      defaultMinMarginPercent: null,
    });
  });

  it("are saved with an empty version and sent as an event without a value", async () => {
    expect(
      await save({ version: null, defaultMinMarginPercent: "20.50" }),
    ).toEqual({ success: true });

    expect(await getSettingsQuery()).toStrictEqual({
      version: NEW_VERSION,
      currency: "PLN",
      defaultTaxRateId: world.inA.standard,
      defaultUnitId: world.inA.pcs,
      defaultMinMarginPercent: "20.5",
    });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.settings-changed",
        payload: {
          changedFields: [
            "currency",
            "defaultTaxRateId",
            "defaultUnitId",
            "defaultMinMarginPercent",
          ],
        },
      },
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("20.5");
  });

  it("refuse a version", async () => {
    expect(await save()).toEqual(RECORD_CHANGED);
    expect(await storedSettings(world.orgA)).toBeNull();
  });

  it("saved by two people at the same time are saved once", async () => {
    const results = await Promise.all([
      save({ version: null, currency: "EUR" }),
      save({ version: null, currency: "USD" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedSettings(world.orgA)).toMatchObject({
      currency: results[0]?.success ? "EUR" : "USD",
    });
  });
});

describe("changed settings", () => {
  beforeEach(seed);

  it("without a margin keep the saved one and name only what changed", async () => {
    expect(await save({ currency: "EUR", defaultUnitId: null })).toEqual({
      success: true,
    });

    expect(await getSettingsQuery()).toStrictEqual({
      version: NEW_VERSION,
      currency: "EUR",
      defaultTaxRateId: world.inA.standard,
      defaultUnitId: null,
      defaultMinMarginPercent: "12.5",
    });
    expect(sentEvents()).toEqual([
      {
        name: "catalog.settings-changed",
        payload: { changedFields: ["currency", "defaultUnitId"] },
      },
    ]);
  });

  it("clear the margin with an empty text, and 0 is not empty", async () => {
    await save({ defaultMinMarginPercent: "" });
    expect(await getSettingsQuery()).toMatchObject({
      defaultMinMarginPercent: null,
    });

    await save({ version: NEW_VERSION, defaultMinMarginPercent: "0" });
    expect(await getSettingsQuery()).toMatchObject({
      defaultMinMarginPercent: "0",
    });
  });

  it("clear the margin with null, which is how a command reads an empty text again", async () => {
    expect(await save({ defaultMinMarginPercent: null })).toEqual({
      success: true,
    });
    expect(await getSettingsQuery()).toMatchObject({
      currency: "PLN",
      defaultMinMarginPercent: null,
    });
  });

  it("without a change write nothing and succeed", async () => {
    expect(await save({ defaultMinMarginPercent: "12.50" })).toEqual({
      success: true,
    });
    expect(await getSettingsQuery()).toMatchObject({ version: SAVED_VERSION });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([null, "2027-03-01T08:59:59.999Z"])(
    "are refused with the old version %j",
    async (version) => {
      expect(await save({ version, currency: "EUR" })).toEqual(RECORD_CHANGED);
      expect(await storedSettings(world.orgA)).toMatchObject({
        currency: "PLN",
        updatedAt: SAVED_AT,
      });
      expect(received).toEqual([]);
    },
  );

  it.each([
    ["a unit of B", "defaultUnitId", () => world.inB.pcs, UNIT_NOT_FOUND],
    ["an unknown unit", "defaultUnitId", () => UNKNOWN_ID, UNIT_NOT_FOUND],
    [
      "a rate of B",
      "defaultTaxRateId",
      () => world.inB.standard,
      TAX_RATE_NOT_FOUND,
    ],
    [
      "an unknown rate",
      "defaultTaxRateId",
      () => UNKNOWN_ID,
      TAX_RATE_NOT_FOUND,
    ],
    [
      "an archived rate",
      "defaultTaxRateId",
      () => seedTaxRate(world.orgA, "Old", "22", { archivedAt: SAVED_AT }),
      TAX_RATE_NOT_FOUND,
    ],
  ])("cannot have %s as a default", async (_name, field, id, refusal) => {
    expect(await save({ currency: "EUR", [field]: await id() })).toEqual(
      refusal,
    );
    expect(await storedSettings(world.orgA)).toMatchObject({
      currency: "PLN",
      defaultUnitId: world.inA.pcs,
      defaultTaxRateId: world.inA.standard,
    });
    expect(received).toEqual([]);
  });

  it.each([
    { currency: "ABC" },
    { currency: "pln" },
    { currency: "" },
    { defaultMinMarginPercent: "100" },
    { defaultMinMarginPercent: "-1" },
    { version: "yesterday" },
  ])("are refused with the input %j", async (fields) => {
    expect(await save(fields)).toEqual(INVALID_INPUT);
    expect(await storedSettings(world.orgA)).toMatchObject({
      currency: "PLN",
      updatedAt: SAVED_AT,
    });
  });

  it("do not touch another organization", async () => {
    await seedSettings(world.orgB, { currency: "USD" });

    await save({ currency: "EUR" });

    expect(await storedSettings(world.orgB)).toMatchObject({
      currency: "USD",
      updatedAt: SAVED_AT,
    });
    await signInAs(world.celina, world.orgB);
    expect(await getSettingsQuery()).toMatchObject({ currency: "USD" });
  });
});
