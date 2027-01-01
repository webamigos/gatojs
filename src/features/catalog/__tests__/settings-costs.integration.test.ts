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
import { setCostsCommand } from "../services/commands/set-costs-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import {
  audits,
  createWorld,
  forgetTraces,
  NOW,
  received,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  signInAs,
  storedCatalog,
  storedSettings,
  type World,
} from "./catalog-fixture";
import { COST_CURRENCY_LOCKED, seedCosts } from "./costs-fixture";

let world: World;

function save(fields: object = {}) {
  return updateSettingsCommand({
    version: SAVED_VERSION,
    currency: "EUR",
    defaultTaxRateId: null,
    defaultUnitId: null,
    ...fields,
  });
}

async function currencyOf(organizationId: string) {
  return (await storedSettings(organizationId))?.currency;
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  await seedSettings(world.orgA);
  await seedSettings(world.orgB);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the currency of costs", () => {
  it.each([
    ["a cost", "80", {}, {}],
    ["a cost of 0", "0", {}, {}],
    ["a cost of an archived variant", "80", { archivedAt: SAVED_AT }, {}],
    ["a cost of an archived product", "80", {}, { archivedAt: SAVED_AT }],
  ])(
    "does not change while there is %s, and nothing else is saved",
    async (_name, cost, variant, product) => {
      const { id, variantIds } = await seedProduct(
        world.orgA,
        world.inA,
        "Cable",
        [{ code: "A1", ...variant }],
        product,
      );
      await seedCosts(world.orgA, id, { costs: [[variantIds[0] ?? "", cost]] });
      const before = await storedCatalog();

      expect(
        await save({
          defaultUnitId: world.inA.pcs,
          defaultMinMarginPercent: "30",
        }),
      ).toEqual(COST_CURRENCY_LOCKED);

      expect(await storedCatalog()).toEqual(before);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);

      expect(
        await save({ currency: "PLN", defaultUnitId: world.inA.pcs }),
      ).toEqual({ success: true });
      expect(await storedSettings(world.orgA)).toMatchObject({
        currency: "PLN",
        defaultUnitId: world.inA.pcs,
      });
    },
  );

  it("changes when only another organization has costs", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgB,
      world.inB,
      "Cable",
      [{ code: "A1" }],
    );
    await seedCosts(world.orgB, id, { costs: [[variantIds[0] ?? "", "80"]] });

    expect(await save()).toEqual({ success: true });
    expect(await currencyOf(world.orgA)).toBe("EUR");
    expect(await currencyOf(world.orgB)).toBe("PLN");
  });

  it("changes when a product has only a lowest margin", async () => {
    const { id } = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1" },
    ]);
    await seedCosts(world.orgA, id, { minimum: "20" });

    expect(await save()).toEqual({ success: true });
    expect(await currencyOf(world.orgA)).toBe("EUR");
  });

  it("changes after the last cost is removed", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [{ code: "A1" }],
    );
    const [variantId = ""] = variantIds;
    await seedCosts(world.orgA, id, { costs: [[variantId, "80"]] });
    expect(await save()).toEqual(COST_CURRENCY_LOCKED);

    expect(
      await setCostsCommand({
        productId: id,
        version: SAVED_VERSION,
        minMarginPercent: "20",
        variants: [{ variantId, cost: "" }],
      }),
    ).toEqual({ success: true });

    expect(await save()).toEqual({ success: true });
    expect(await currencyOf(world.orgA)).toBe("EUR");
  });

  it("and the first cost do not pass each other", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [{ code: "A1" }],
    );

    const [settings, costs] = await Promise.all([
      save(),
      setCostsCommand({
        productId: id,
        version: null,
        minMarginPercent: "",
        variants: [{ variantId: variantIds[0], cost: "80" }],
      }),
    ]);

    expect(costs).toEqual({ success: true });
    expect([settings, await currencyOf(world.orgA)]).toEqual(
      settings.success
        ? [{ success: true }, "EUR"]
        : [COST_CURRENCY_LOCKED, "PLN"],
    );
  });
});
