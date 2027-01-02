import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      catalog: { permissions: { "catalog.view": ["owner", "admin"] } },
    },
    organizationRoles: {
      viewer: {
        base: "member",
        label: { en: "Viewer", pl: "Widz" },
        permissions: ["catalog.view"],
      },
      editor: {
        base: "member",
        label: { en: "Editor", pl: "Redaktor" },
        permissions: ["catalog.view", "catalog.edit"],
      },
      pricer: {
        base: "member",
        label: { en: "Pricer", pl: "Cennikowy" },
        permissions: ["catalog.view", "catalog.edit-prices"],
      },
    },
  },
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
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { listUnitsQuery } from "../services/queries/list-units-query";
import { listTaxRatesQuery } from "../services/queries/list-tax-rates-query";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import { listProductsQuery } from "../services/queries/list-products-query";
import { getProductQuery } from "../services/queries/get-product-query";
import { searchVariantsQuery } from "../services/queries/search-variants-query";
import {
  createWorld,
  DENIED,
  giveRole,
  PAGE_NOT_FOUND,
  REDIRECT_TO_SIGN_IN,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  signInAs,
  signOut,
  storedCatalog,
  storedSettings,
  type World,
} from "./catalog-fixture";

let world: World;
let product: string;

const queries: [string, () => Promise<unknown>][] = [
  ["listUnits", () => listUnitsQuery()],
  ["listTaxRates", () => listTaxRatesQuery()],
  ["getSettings", () => getSettingsQuery()],
  ["listProducts", () => listProductsQuery({})],
  ["getProduct", () => getProductQuery(product)],
  ["searchVariants", () => searchVariantsQuery("A1")],
];

function saveSettings(fields: object) {
  return updateSettingsCommand({
    version: SAVED_VERSION,
    currency: "EUR",
    defaultTaxRateId: null,
    defaultUnitId: null,
    ...fields,
  });
}

beforeEach(async () => {
  world = await createWorld();
  product = (
    await seedProduct(world.orgA, world.inA, "Cable", [{ code: "A1" }])
  ).id;
  await seedSettings(world.orgA, { defaultMinMarginPercent: "12.5" });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(queries)("the query %s", (_name, query) => {
  it("answers only a person with the right to see the catalog", async () => {
    await expect(query()).rejects.toMatchObject(PAGE_NOT_FOUND);

    await giveRole(world.marek, world.orgA, "viewer");

    expect(await query()).toBeTruthy();
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(query()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});

describe("a person who may change prices and not see costs", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "pricer"));

  it("sees settings without the margin", async () => {
    expect(await getSettingsQuery()).toStrictEqual({
      version: SAVED_VERSION,
      currency: "PLN",
      defaultTaxRateId: null,
      defaultUnitId: null,
    });
  });

  it("saves settings without the margin, and the saved one stays", async () => {
    expect(await saveSettings({})).toEqual({ success: true });
    expect(
      (await storedSettings(world.orgA))?.defaultMinMarginPercent?.toString(),
    ).toBe("12.5");
    expect(await storedSettings(world.orgA)).toMatchObject({ currency: "EUR" });
  });

  it.each(["20", "", "12.5"])(
    "cannot send the margin %j, and nothing is saved",
    async (defaultMinMarginPercent) => {
      const before = await storedCatalog();

      expect(await saveSettings({ defaultMinMarginPercent })).toEqual(DENIED);
      expect(await storedCatalog()).toEqual(before);
    },
  );

  it("cannot change products, units and tax rates", async () => {
    expect(await saveUnitCommand({ name: "box", quantityDigits: 0 })).toEqual(
      DENIED,
    );
    expect(await archiveProductCommand({ recordId: product })).toEqual(DENIED);
  });
});

describe("a person who may change products and not prices", () => {
  it("adds a unit and does not change the settings", async () => {
    await giveRole(world.marek, world.orgA, "editor");

    expect(
      await saveUnitCommand({ name: "box", quantityDigits: 0 }),
    ).toMatchObject({ success: true });
    expect(await saveSettings({})).toEqual(DENIED);
    expect(await storedSettings(world.orgA)).toMatchObject({ currency: "PLN" });
  });
});
