import type { Prisma } from "@/generated/prisma/client";
import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { AuditEvent } from "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { vi } from "vitest";

type GetSession = typeof auth.api.getSession;

export interface Person {
  id: string;
  role: "user" | "superadmin";
}

export interface Dictionaries {
  pcs: string;
  hour: string;
  standard: string;
  reduced: string;
}

export interface World {
  olga: Person;
  marek: Person;
  celina: Person;
  support: Person;
  orgA: string;
  orgB: string;
  inA: Dictionaries;
  inB: Dictionaries;
}

export const LOW_ID = "0190a000-0000-7000-8000-000000000001";
export const MIDDLE_ID = "0190a000-0000-7000-8000-000000000002";
export const HIGH_ID = "0190a000-0000-7000-8000-000000000003";
export const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

export const NOW = new Date("2027-03-01T10:00:00.000Z");
export const SAVED_AT = new Date("2027-03-01T09:00:00.000Z");
export const SAVED_VERSION = "2027-03-01T09:00:00.000Z";
export const NEW_VERSION = "2027-03-01T10:00:00.000Z";

export const REDIRECT_TO_SIGN_IN = {
  digest: "NEXT_REDIRECT;replace;/sign-in;307;",
};
export const PAGE_NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const DENIED = refused("core.denied", "You do not have permission");
export const INVALID_INPUT = refused("core.invalid-input", "Invalid data");
export const NOT_FOUND = refused(
  "core.record-not-found",
  "The record was not found",
);
export const RECORD_CHANGED = refused(
  "core.record-changed",
  "Somebody saved this record first. Your changes are not saved.",
);
export const ALREADY_ARCHIVED = refused(
  "core.already-archived",
  "This record is already archived",
);
export const NOT_ARCHIVED = refused(
  "core.not-archived",
  "This record is not archived",
);
export const CONFIRMATION_REQUIRED = refused(
  "core.service-mode-confirmation-required",
  "Confirm the change in service mode",
);
export const SAVE_FAILED = refused(
  "catalog.save-failed",
  "The catalog could not be saved. Try again",
);
export const CODE_TAKEN = refused(
  "catalog.code-taken",
  "Another product has this code",
);
export const LAST_VARIANT = refused(
  "catalog.last-variant",
  "A product needs at least one variant",
);
export const VARIANT_UNNAMED = refused(
  "catalog.variant-unnamed",
  "Give every variant a name first",
);
export const UNIT_IN_USE = refused(
  "catalog.unit-in-use",
  "Products use this unit",
);
export const UNIT_NAME_TAKEN = refused(
  "catalog.unit-name-taken",
  "There already is a unit with this name",
);
export const UNIT_NOT_FOUND = refused(
  "catalog.unit-not-found",
  "There is no such unit",
);
export const TAX_RATE_IN_USE = refused(
  "catalog.tax-rate-in-use",
  "Products use this rate",
);
export const TAX_RATE_NOT_FOUND = refused(
  "catalog.tax-rate-not-found",
  "There is no such tax rate",
);

export const VARIANT_NOT_FOUND = refused(
  "catalog.variant-not-found",
  "There is no such product",
);
export const INVALID_PERIOD = refused(
  "catalog.invalid-period",
  "The last day must not be before the first day",
);
export const CURRENCY_LOCKED = refused(
  "catalog.currency-locked",
  "The currency of a list with prices cannot change",
);
export const DUPLICATE_STEP = refused(
  "catalog.duplicate-step",
  "The same quantity is given twice for one product",
);
export const INVALID_QUANTITY = refused(
  "catalog.invalid-quantity",
  "The quantity does not fit the unit",
);
export const GROUP_NOT_FOUND = refused(
  "contacts.group-not-found",
  "There is no such group",
);

export const audits: AuditEvent[] = [];
export const received: AnyDomainEvent[] = [];

function recorderOf(event: string) {
  return {
    id: `catalog.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordTraces(): void {
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "catalog",
    value: {
      "catalog.dictionary-changed": recorderOf("dictionary-changed"),
      "catalog.settings-changed": recorderOf("settings-changed"),
      "catalog.product-created": recorderOf("product-created"),
      "catalog.product-updated": recorderOf("product-updated"),
      "catalog.product-archived": recorderOf("product-archived"),
      "catalog.product-restored": recorderOf("product-restored"),
      "catalog.variant-archived": recorderOf("variant-archived"),
      "catalog.variant-restored": recorderOf("variant-restored"),
      "catalog.price-list-saved": recorderOf("price-list-saved"),
      "catalog.prices-changed": recorderOf("prices-changed"),
      "catalog.price-list-archived": recorderOf("price-list-archived"),
      "catalog.price-list-restored": recorderOf("price-list-restored"),
      "catalog.costs-changed": recorderOf("costs-changed"),
    },
  });
}

export function forgetTraces(): void {
  audits.length = 0;
  received.length = 0;
}

export function sentEvents(): { name: string; payload: unknown }[] {
  return received.map(({ name, payload }) => ({ name, payload }));
}

function setSession(value: object | null): void {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => value) as unknown as GetSession,
  );
}

export function signOut(): void {
  setSession(null);
}

export async function signInAs(
  { id, role }: Person,
  organizationId: string,
  impersonatedBy: string | null = null,
): Promise<void> {
  const session = await createSession({
    userId: id,
    activeOrganizationId: organizationId,
  });
  setSession({
    user: { id, role },
    session: {
      id: session.id,
      activeOrganizationId: organizationId,
      impersonatedBy,
    },
  });
}

async function person(
  name: string,
  role: Person["role"] = "user",
): Promise<Person> {
  const { id } = await createUser({ email: `${name}@example.com`, role });
  return { id, role };
}

export async function giveRole(
  { id }: Person,
  organizationId: string,
  role: string,
): Promise<void> {
  await prisma.member.updateMany({
    where: { userId: id, organizationId },
    data: { role },
  });
}

const SAVED = { createdAt: SAVED_AT, updatedAt: SAVED_AT };

export async function seedUnit(
  organizationId: string,
  fields: { name: string; nameKey: string; quantityDigits?: number },
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.catalogUnit.create({
      data: { ...SAVED, ...fields, organizationId },
    }),
  );
  return id;
}

export async function seedTaxRate(
  organizationId: string,
  name: string,
  percent: string,
  fields: { id?: string; archivedAt?: Date } = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.taxRate.create({
      data: { ...SAVED, ...fields, organizationId, name, percent },
    }),
  );
  return id;
}

export async function seedDictionaries(
  organizationId: string,
): Promise<Dictionaries> {
  return {
    pcs: await seedUnit(organizationId, {
      name: "pcs",
      nameKey: "pcs",
      quantityDigits: 1,
    }),
    hour: await seedUnit(organizationId, {
      name: "h",
      nameKey: "h",
      quantityDigits: 2,
    }),
    standard: await seedTaxRate(organizationId, "Standard", "23"),
    reduced: await seedTaxRate(organizationId, "Reduced", "8.5"),
  };
}

export async function seedSettings(
  organizationId: string,
  fields: Partial<Prisma.CatalogSettingsUncheckedCreateInput> = {},
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.catalogSettings.create({
      data: { ...SAVED, currency: "PLN", ...fields, organizationId },
    }),
  );
}

export interface SeededVariant {
  id?: string;
  code: string;
  name?: string;
  position?: number;
  archivedAt?: Date;
}

// WHY: the key is not counted here, so a seeded code must already be in upper case.
export async function seedProduct(
  organizationId: string,
  { pcs, standard }: Dictionaries,
  name: string,
  variants: SeededVariant[],
  fields: Partial<Prisma.ProductUncheckedCreateInput> = {},
): Promise<{ id: string; variantIds: string[] }> {
  return withoutTenantScope("test seed", async () => {
    const { id } = await prisma.product.create({
      data: {
        ...SAVED,
        unitId: pcs,
        taxRateId: standard,
        ...fields,
        organizationId,
        name,
      },
    });
    const variantIds: string[] = [];
    for (const [position, variant] of variants.entries()) {
      const saved = await prisma.productVariant.create({
        data: {
          ...SAVED,
          position,
          ...variant,
          organizationId,
          productId: id,
          codeKey: variant.code,
        },
      });
      variantIds.push(saved.id);
    }
    return { id, variantIds };
  });
}

export async function seedGroup(
  organizationId: string,
  name: string,
  nameKey: string,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.companyGroup.create({
      data: { ...SAVED, organizationId, name, nameKey },
    }),
  );
  return id;
}

export async function seedCustomer(
  organizationId: string,
  name: string,
  fields: { groupId?: string; archivedAt?: Date } = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.company.create({
      data: { ...SAVED, ...fields, organizationId, name },
      select: { id: true },
    }),
  );
  return id;
}

export type SeededPrice = [
  variantId: string,
  minQuantity: string,
  unitPrice: string,
];

interface SeededPriceList {
  currency?: string;
  forEveryone?: boolean;
  groupIds?: string[];
  validFrom?: string;
  validTo?: string;
  createdAt?: Date;
  archivedAt?: Date;
  prices?: SeededPrice[];
}

function dateColumn(day: string | undefined): Date | null {
  return day === undefined ? null : new Date(`${day}T00:00:00.000Z`);
}

export async function seedPriceList(
  organizationId: string,
  name: string,
  {
    groupIds = [],
    prices = [],
    validFrom,
    validTo,
    ...fields
  }: SeededPriceList = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", async () => {
    const list = await prisma.priceList.create({
      data: {
        ...SAVED,
        currency: "PLN",
        forEveryone: true,
        ...fields,
        validFrom: dateColumn(validFrom),
        validTo: dateColumn(validTo),
        organizationId,
        name,
      },
    });
    await prisma.priceListGroup.createMany({
      data: groupIds.map((groupId) => ({
        organizationId,
        priceListId: list.id,
        groupId,
      })),
    });
    await prisma.priceListItem.createMany({
      data: prices.map(([variantId, minQuantity, unitPrice]) => ({
        organizationId,
        priceListId: list.id,
        variantId,
        minQuantity,
        unitPrice,
      })),
    });
    return list;
  });
  return id;
}

export function storedPriceList(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.priceList.findFirst({ where: { id, archivedAt: anyArchiveState } }),
  );
}

export async function storedGroupIds(priceListId: string): Promise<string[]> {
  const groups = await withoutTenantScope("test assertion", () =>
    prisma.priceListGroup.findMany({ where: { priceListId } }),
  );
  return groups.map(({ groupId }) => groupId).toSorted();
}

export async function storedPrices(
  priceListId: string,
): Promise<SeededPrice[]> {
  const items = await withoutTenantScope("test assertion", () =>
    prisma.priceListItem.findMany({
      where: { priceListId },
      orderBy: [{ variantId: "asc" }, { minQuantity: "asc" }],
    }),
  );
  return items.map(({ variantId, minQuantity, unitPrice }) => [
    variantId,
    minQuantity.toString(),
    unitPrice.toString(),
  ]);
}

export function storedProduct(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.product.findFirst({ where: { id, archivedAt: anyArchiveState } }),
  );
}

export function storedVariants(productId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.productVariant.findMany({
      where: { productId, archivedAt: anyArchiveState },
      orderBy: { position: "asc" },
    }),
  );
}

export async function storedCodes(productId: string): Promise<string[]> {
  return (await storedVariants(productId)).map(({ code }) => code);
}

export function storedSettings(organizationId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.catalogSettings.findFirst({ where: { organizationId } }),
  );
}

export function storedCatalog(organizationId?: string) {
  const where = { organizationId };
  const inEveryState = { organizationId, archivedAt: anyArchiveState };
  const orderBy = { id: "asc" } as const;
  return withoutTenantScope("test assertion", async () => ({
    units: await prisma.catalogUnit.findMany({ where, orderBy }),
    taxRates: await prisma.taxRate.findMany({ where: inEveryState, orderBy }),
    settings: await prisma.catalogSettings.findMany({ where, orderBy }),
    products: await prisma.product.findMany({ where: inEveryState, orderBy }),
    variants: await prisma.productVariant.findMany({
      where: inEveryState,
      orderBy,
    }),
    priceLists: await prisma.priceList.findMany({
      where: inEveryState,
      orderBy,
    }),
    priceListGroups: await prisma.priceListGroup.findMany({ where, orderBy }),
    prices: await prisma.priceListItem.findMany({ where, orderBy }),
    costs: await prisma.variantCost.findMany({ where, orderBy }),
    margins: await prisma.productMargin.findMany({ where, orderBy }),
  }));
}

export async function createWorld(): Promise<World> {
  await resetDatabase();
  signOut();
  const olga = await person("olga");
  const marek = await person("marek");
  const celina = await person("celina");
  const support = await person("support", "superadmin");
  const { id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: olga.id, role: "owner" },
      { userId: marek.id, role: "member" },
    ],
  });
  const { id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: celina.id, role: "owner" }],
  });
  const inA = await seedDictionaries(orgA);
  const inB = await seedDictionaries(orgB);
  return { olga, marek, celina, support, orgA, orgB, inA, inB };
}

const TABLES = [
  "catalog_units",
  "catalog_tax_rates",
  "catalog_settings",
  "catalog_products",
  "catalog_product_variants",
  "catalog_price_lists",
  "catalog_price_list_groups",
  "catalog_price_list_items",
  "catalog_variant_costs",
  "catalog_product_margins",
];

export async function refuseWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_catalog_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  for (const table of TABLES) {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_catalog_write BEFORE INSERT OR UPDATE OR DELETE ON ${table}
       FOR EACH ROW EXECUTE FUNCTION refuse_catalog_write()`,
    );
  }
}

export async function refuseCommits(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_catalog_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this commit'; END $$`,
  );
  for (const table of TABLES) {
    await prisma.$executeRawUnsafe(
      `CREATE CONSTRAINT TRIGGER refuse_catalog_write
       AFTER INSERT OR UPDATE OR DELETE ON ${table}
       DEFERRABLE INITIALLY DEFERRED
       FOR EACH ROW EXECUTE FUNCTION refuse_catalog_write()`,
    );
  }
}

export async function allowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_catalog_write() CASCADE",
  );
}
