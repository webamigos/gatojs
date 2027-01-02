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
import { savePriceListCommand } from "../services/commands/save-price-list-command";
import { setPricesCommand } from "../services/commands/set-prices-command";
import { archivePriceListCommand } from "../services/commands/archive-price-list-command";
import { restorePriceListCommand } from "../services/commands/restore-price-list-command";
import { getPriceListQuery } from "../services/queries/get-price-list-query";
import { listCustomerGroupsQuery } from "../services/queries/list-customer-groups-query";
import { listPriceListsQuery } from "../services/queries/list-price-lists-query";
import { listPricesQuery } from "../services/queries/list-prices-query";
import { listProductPricesQuery } from "../services/queries/list-product-prices-query";
import { previewPriceQuery } from "../services/queries/preview-price-query";
import {
  createWorld,
  DENIED,
  giveRole,
  PAGE_NOT_FOUND,
  REDIRECT_TO_SIGN_IN,
  SAVED_VERSION,
  seedGroup,
  seedPriceList,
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
let variant: string;
let priceList: string;

const queries: [string, () => Promise<unknown>][] = [
  ["listUnits", () => listUnitsQuery()],
  ["listTaxRates", () => listTaxRatesQuery()],
  ["getSettings", () => getSettingsQuery()],
  ["listProducts", () => listProductsQuery({})],
  ["getProduct", () => getProductQuery(product)],
  ["searchVariants", () => searchVariantsQuery("A1")],
  ["listPriceLists", () => listPriceListsQuery({})],
  ["getPriceList", () => getPriceListQuery(priceList)],
  ["listPrices", () => listPricesQuery(priceList, {})],
  ["listProductPrices", () => listProductPricesQuery(product)],
  [
    "previewPrice",
    () =>
      previewPriceQuery({
        companyId: null,
        currency: "PLN",
        day: "2027-03-15",
        variantId: variant,
        quantity: "1",
      }),
  ],
];

const priceCommands: [string, () => Promise<unknown>][] = [
  [
    "savePriceList",
    () =>
      savePriceListCommand({
        name: "Spring",
        currency: "PLN",
        forEveryone: true,
        groupIds: [],
        validFrom: null,
        validTo: null,
      }),
  ],
  [
    "setPrices",
    () =>
      setPricesCommand({
        priceListId: priceList,
        version: SAVED_VERSION,
        variants: [
          {
            variantId: variant,
            steps: [{ minQuantity: "0", unitPrice: "21" }],
          },
        ],
      }),
  ],
  ["archivePriceList", () => archivePriceListCommand({ recordId: priceList })],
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
  const cable = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  product = cable.id;
  variant = cable.variantIds[0] ?? "";
  priceList = await seedPriceList(world.orgA, "Standard", {
    prices: [[variant, "0", "20"]],
  });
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

describe.each(priceCommands)("the command %s", (_name, command) => {
  it("is for a person who may change prices and not for one who may change products", async () => {
    await giveRole(world.marek, world.orgA, "editor");
    const before = await storedCatalog();

    expect(await command()).toEqual(DENIED);
    expect(await storedCatalog()).toEqual(before);

    await giveRole(world.marek, world.orgA, "pricer");

    expect(await command()).toMatchObject({ success: true });
  });
});

describe("a price list in the archive", () => {
  it("is restored only by a person who may change prices", async () => {
    const former = await seedPriceList(world.orgA, "Former", {
      archivedAt: new Date("2027-02-01T00:00:00.000Z"),
    });

    await giveRole(world.marek, world.orgA, "editor");
    expect(await restorePriceListCommand({ recordId: former })).toEqual(DENIED);

    await giveRole(world.marek, world.orgA, "pricer");
    expect(await restorePriceListCommand({ recordId: former })).toMatchObject({
      success: true,
    });
  });
});

describe("the groups to choose for a price list", () => {
  beforeEach(() => seedGroup(world.orgA, "Wholesale", "wholesale"));

  it.each(["viewer", "editor"])("are not for the role %s", async (role) => {
    await giveRole(world.marek, world.orgA, role);

    await expect(listCustomerGroupsQuery()).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
  });

  it("are for a person who may change prices, also without the right to see contacts", async () => {
    await giveRole(world.marek, world.orgA, "pricer");

    expect(await listCustomerGroupsQuery()).toMatchObject([
      { label: "Wholesale" },
    ]);
  });

  it("are not for a visitor without a session", async () => {
    signOut();

    await expect(listCustomerGroupsQuery()).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
