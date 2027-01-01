import { saveUnitCommand } from "../services/commands/save-unit-command";
import { deleteUnitCommand } from "../services/commands/delete-unit-command";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { archiveTaxRateCommand } from "../services/commands/archive-tax-rate-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { createProductCommand } from "../services/commands/create-product-command";
import { updateProductCommand } from "../services/commands/update-product-command";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { restoreProductCommand } from "../services/commands/restore-product-command";
import { archiveVariantCommand } from "../services/commands/archive-variant-command";
import { restoreVariantCommand } from "../services/commands/restore-variant-command";
import { archivePriceListCommand } from "../services/commands/archive-price-list-command";
import { restorePriceListCommand } from "../services/commands/restore-price-list-command";
import { savePriceListCommand } from "../services/commands/save-price-list-command";
import { setPricesCommand } from "../services/commands/set-prices-command";
import { setCostsCommand } from "../services/commands/set-costs-command";
import {
  SAVED_AT,
  SAVED_VERSION,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedSettings,
  type Dictionaries,
  type World,
} from "./catalog-fixture";

export interface Records {
  unit: string;
  taxRate: string;
  product: string;
  variant: string;
  lastVariant: string;
  archivedProduct: string;
  archivedVariant: string;
  group: string;
  priceList: string;
  archivedPriceList: string;
}

export async function seedRecords(
  organizationId: string,
  dictionaries: Dictionaries,
): Promise<Records> {
  const cable = await seedProduct(organizationId, dictionaries, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    { code: "A3", name: "30 m" },
  ]);
  const old = await seedProduct(
    organizationId,
    dictionaries,
    "Old",
    [{ code: "O1" }],
    { archivedAt: SAVED_AT },
  );
  await seedSettings(organizationId);
  const [variant = "", archivedVariant = "", lastVariant = ""] =
    cable.variantIds;
  return {
    unit: dictionaries.hour,
    taxRate: dictionaries.reduced,
    product: cable.id,
    variant,
    lastVariant,
    archivedProduct: old.id,
    archivedVariant,
    group: await seedGroup(organizationId, "Wholesale", "wholesale"),
    priceList: await seedPriceList(organizationId, "Standard", {
      prices: [[variant, "0", "20"]],
    }),
    archivedPriceList: await seedPriceList(organizationId, "Former", {
      archivedAt: SAVED_AT,
    }),
  };
}

export const productValues = ({ inA }: World) => ({
  name: "New",
  description: "",
  unitId: inA.pcs,
  taxRateId: inA.standard,
});

export const priceListValues = (own: Records) => ({
  name: "Spring",
  currency: "PLN",
  forEveryone: false,
  groupIds: [own.group],
  validFrom: null,
  validTo: null,
});

export const pricesOf = (priceListId: string, variantId: string) => ({
  priceListId,
  version: SAVED_VERSION,
  variants: [{ variantId, steps: [{ minQuantity: "0", unitPrice: "21" }] }],
});

export const costsOf = (productId: string, variantId: string) => ({
  productId,
  version: null,
  minMarginPercent: "20",
  variants: [{ variantId, cost: "80" }],
});

export type Command = (
  input: unknown,
  confirmation?: unknown,
) => Promise<unknown>;

export const COMMANDS: [
  string,
  Command,
  (world: World, own: Records) => object,
][] = [
  ["saveUnit", saveUnitCommand, () => ({ name: "box", quantityDigits: 0 })],
  ["deleteUnit", deleteUnitCommand, (_world, own) => ({ id: own.unit })],
  ["saveTaxRate", saveTaxRateCommand, () => ({ name: "Zero", percent: "0" })],
  [
    "archiveTaxRate",
    archiveTaxRateCommand,
    (_world, own) => ({ recordId: own.taxRate }),
  ],
  [
    "updateSettings",
    updateSettingsCommand,
    () => ({
      version: SAVED_VERSION,
      currency: "EUR",
      defaultTaxRateId: null,
      defaultUnitId: null,
    }),
  ],
  [
    "createProduct",
    createProductCommand,
    (world) => ({
      ...productValues(world),
      variants: [{ code: "N1", name: "" }],
    }),
  ],
  [
    "updateProduct",
    updateProductCommand,
    (world, own) => ({
      ...productValues(world),
      id: own.product,
      version: SAVED_VERSION,
      variants: [
        { id: own.variant, code: "A1", name: "10 m" },
        { id: own.lastVariant, code: "A3", name: "30 m" },
      ],
    }),
  ],
  [
    "archiveProduct",
    archiveProductCommand,
    (_world, own) => ({ recordId: own.product }),
  ],
  [
    "restoreProduct",
    restoreProductCommand,
    (_world, own) => ({ recordId: own.archivedProduct }),
  ],
  [
    "archiveVariant",
    archiveVariantCommand,
    (_world, own) => ({ recordId: own.variant }),
  ],
  [
    "restoreVariant",
    restoreVariantCommand,
    (_world, own) => ({ recordId: own.archivedVariant }),
  ],
  [
    "savePriceList",
    savePriceListCommand,
    (_world, own) => priceListValues(own),
  ],
  [
    "savePriceList of a saved one",
    savePriceListCommand,
    (_world, own) => ({
      ...priceListValues(own),
      id: own.priceList,
      version: SAVED_VERSION,
    }),
  ],
  [
    "setPrices",
    setPricesCommand,
    (_world, own) => pricesOf(own.priceList, own.variant),
  ],
  [
    "setCosts",
    setCostsCommand,
    (_world, own) => costsOf(own.product, own.variant),
  ],
  [
    "archivePriceList",
    archivePriceListCommand,
    (_world, own) => ({ recordId: own.priceList }),
  ],
  [
    "restorePriceList",
    restorePriceListCommand,
    (_world, own) => ({ recordId: own.archivedPriceList }),
  ],
];
