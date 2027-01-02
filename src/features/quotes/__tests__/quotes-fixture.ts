import {
  createWorld,
  SAVED_AT,
  seedCustomer,
  seedPriceList,
  seedProduct,
  seedTaxRate,
  type Person,
  type World,
} from "@/features/catalog/__tests__/catalog-fixture";
import {
  linkPerson,
  seedPerson,
} from "@/features/contacts/__tests__/people-fixture";
import type { Prisma } from "@/generated/prisma/client";
import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { AuditEvent } from "@/shared/lib/audit";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { QuoteInput } from "../contracts/quote.schemas";

export {
  ALREADY_ARCHIVED,
  CONFIRMATION_REQUIRED,
  DENIED,
  giveRole,
  INVALID_INPUT,
  INVALID_QUANTITY,
  NEW_VERSION,
  NOT_ARCHIVED,
  NOT_FOUND,
  NOW,
  PAGE_NOT_FOUND,
  RECORD_CHANGED,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedTaxRate,
  signInAs,
  signOut,
  TAX_RATE_NOT_FOUND,
  UNKNOWN_ID,
  VARIANT_NOT_FOUND,
} from "@/features/catalog/__tests__/catalog-fixture";
export {
  COMPANY_NOT_FOUND,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
} from "@/features/contacts/__tests__/contacts-fixture";
export {
  linkPerson,
  seedPerson,
} from "@/features/contacts/__tests__/people-fixture";

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const SAVE_FAILED = refused(
  "quotes.save-failed",
  "The quote could not be saved. Try again",
);
export const NOT_A_DRAFT = refused(
  "quotes.not-a-draft",
  "This version can no longer be changed",
);
export const AMOUNT_TOO_LARGE = refused(
  "quotes.amount-too-large",
  "The amount is too large. Check the price and the quantity",
);
export const PRICE_MISSING = refused(
  "quotes.price-missing",
  "An item has no price. Enter it",
);
export const OWNER_NOT_MEMBER = refused(
  "quotes.owner-not-member",
  "The salesperson does not belong to the organization",
);
export const STILL_OPEN = refused(
  "quotes.still-open",
  "This quote waits for an approval or an answer, so it cannot be archived",
);

export interface Records {
  cable: string;
  lamp: string;
  unpriced: string;
  exempt: string;
  northwind: string;
  contoso: string;
  anna: string;
  ewa: string;
  priceList: string;
}

export interface QuotesWorld extends World {
  own: Records;
  foreign: Records;
}

async function seedRecords(
  organizationId: string,
  dictionaries: World["inA"],
): Promise<Records> {
  const product = await seedProduct(
    organizationId,
    dictionaries,
    "Cable",
    [{ code: "X1", name: "10 m" }],
    { description: "Copper" },
  );
  const lamp = await seedProduct(
    organizationId,
    dictionaries,
    "Lamp",
    [{ code: "Y1" }],
    { taxRateId: dictionaries.reduced, description: "LED" },
  );
  const unpriced = await seedProduct(
    organizationId,
    dictionaries,
    "Special",
    [{ code: "Z1" }],
    { description: "On request" },
  );
  const cableId = product.variantIds[0] ?? "";
  const lampId = lamp.variantIds[0] ?? "";
  const northwind = await seedCustomer(organizationId, "Northwind");
  const contoso = await seedCustomer(organizationId, "Contoso");
  const anna = await seedPerson(organizationId, {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@northwind.example",
  });
  const ewa = await seedPerson(organizationId, {
    firstName: "Ewa",
    lastName: "Adamska",
  });
  await linkPerson(organizationId, northwind, anna);
  await linkPerson(organizationId, contoso, ewa);
  return {
    cable: cableId,
    lamp: lampId,
    unpriced: unpriced.variantIds[0] ?? "",
    exempt: await seedTaxRate(organizationId, "Exempt", "0"),
    northwind,
    contoso,
    anna,
    ewa,
    priceList: await seedPriceList(organizationId, "Standard", {
      prices: [
        [cableId, "0", "100"],
        [lampId, "0", "40"],
      ],
    }),
  };
}

export async function createQuotesWorld(): Promise<QuotesWorld> {
  const world = await createWorld();
  await prisma.organization.updateMany({
    data: { timezone: "Europe/Warsaw" },
  });
  return {
    ...world,
    own: await seedRecords(world.orgA, world.inA),
    foreign: await seedRecords(world.orgB, world.inB),
  };
}

export function quoteInput(
  { cable, northwind }: Records,
  fields: Partial<QuoteInput> = {},
): QuoteInput {
  return {
    companyId: northwind,
    personId: null,
    ownerId: null,
    currency: "PLN",
    validUntil: "2027-03-31",
    introduction: null,
    terms: null,
    internalNote: null,
    items: [{ variantId: cable, quantity: "2", discountPercent: "10" }],
    ...fields,
  };
}

export function typedItem(taxRateId: string, fields: object = {}) {
  return {
    variantId: null,
    code: null,
    name: "Delivery",
    description: null,
    unitName: "pcs",
    quantity: "1",
    unitPrice: "50",
    discountPercent: "0",
    taxRateId,
    ...fields,
  };
}

export function confirmationOf(organizationId: string) {
  return { serviceModeConfirmed: true, organizationId };
}

const SAVED = { createdAt: SAVED_AT, updatedAt: SAVED_AT };

type VersionFields = Partial<
  Omit<Prisma.QuoteVersionUncheckedCreateInput, "validUntil" | "items">
> & { validUntil?: string };

type ItemFields = Partial<Prisma.QuoteItemUncheckedCreateInput>;

export async function seedVersion(
  organizationId: string,
  quoteId: string,
  taxRateId: string,
  { validUntil = "2027-03-20", ...fields }: VersionFields = {},
  items: ItemFields[] = [{}],
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", async () => {
    const { number } = await prisma.quote.findFirstOrThrow({
      where: { id: quoteId, archivedAt: anyArchiveState },
      select: { number: true },
    });
    const version = await prisma.quoteVersion.create({
      data: {
        ...SAVED,
        quoteNumber: number,
        versionNumber: 1,
        net: "70",
        tax: "16.1",
        gross: "86.1",
        ...fields,
        validUntil: new Date(`${validUntil}T00:00:00.000Z`),
        organizationId,
        quoteId,
      },
    });
    await prisma.quoteItem.createMany({
      data: items.map((item, position) => ({
        ...SAVED,
        position,
        name: "Saved item",
        unitName: "pcs",
        quantityDigits: 1,
        quantity: "1",
        unitPrice: "70",
        discountPercent: "0",
        net: "70",
        taxRateName: "Saved rate",
        taxPercent: "23",
        taxRateId,
        ...item,
        organizationId,
        versionId: version.id,
      })),
    });
    await prisma.quote.updateMany({
      where: { id: quoteId, archivedAt: anyArchiveState },
      data: { currentVersionId: version.id, updatedAt: SAVED_AT },
    });
    return version;
  });
  return id;
}

interface QuoteSeed {
  quote?: Partial<Prisma.QuoteUncheckedCreateInput>;
  version?: VersionFields;
  items?: ItemFields[];
}

export async function seedQuote(
  organizationId: string,
  { northwind, exempt }: Records,
  number: string,
  { quote = {}, version, items }: QuoteSeed = {},
): Promise<{ id: string; versionId: string }> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.quote.create({
      data: {
        ...SAVED,
        companyId: northwind,
        currency: "PLN",
        ...quote,
        organizationId,
        number,
      },
      select: { id: true },
    }),
  );
  return {
    id,
    versionId: await seedVersion(organizationId, id, exempt, version, items),
  };
}

export function storedQuote(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.quote.findFirst({ where: { id, archivedAt: anyArchiveState } }),
  );
}

export function storedVersions(quoteId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.quoteVersion.findMany({
      where: { quoteId },
      orderBy: { versionNumber: "asc" },
    }),
  );
}

export async function storedItems(versionId: string) {
  const items = await withoutTenantScope("test assertion", () =>
    prisma.quoteItem.findMany({
      where: { versionId },
      orderBy: { position: "asc" },
    }),
  );
  return items.map(
    ({
      quantity,
      listPrice,
      unitPrice,
      discountPercent,
      net,
      taxPercent,
      ...item
    }) => ({
      ...item,
      quantity: quantity.toFixed(),
      listPrice: listPrice?.toFixed() ?? null,
      unitPrice: unitPrice.toFixed(),
      discountPercent: discountPercent.toFixed(),
      net: net.toFixed(),
      taxPercent: taxPercent.toFixed(),
    }),
  );
}

export async function storedSums(quoteId: string) {
  return (await storedVersions(quoteId)).map(({ net, tax, gross }) => ({
    net: net.toFixed(),
    tax: tax.toFixed(),
    gross: gross.toFixed(),
  }));
}

export function storedQuotes(organizationId?: string) {
  const where = { organizationId };
  const orderBy = { id: "asc" } as const;
  return withoutTenantScope("test assertion", async () => ({
    quotes: await prisma.quote.findMany({
      where: { organizationId, archivedAt: anyArchiveState },
      orderBy,
    }),
    versions: await prisma.quoteVersion.findMany({ where, orderBy }),
    items: await prisma.quoteItem.findMany({ where, orderBy }),
    answers: await prisma.quoteAnswer.findMany({ where, orderBy }),
    settings: await prisma.quoteSettings.findMany({ where, orderBy }),
    links: await prisma.shareLink.findMany({ where, orderBy }),
  }));
}

export async function leaveOrganization(
  { id }: Person,
  organizationId: string,
): Promise<void> {
  await prisma.member.deleteMany({ where: { userId: id, organizationId } });
}

export async function archiveCompany(id: string): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.company.updateMany({
      where: { id },
      data: { archivedAt: SAVED_AT },
    }),
  );
}

export const audits: AuditEvent[] = [];
export const received: AnyDomainEvent[] = [];

function recorderOf(event: string, module = "quotes") {
  return {
    id: `${module}.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordQuoteTraces(): void {
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "quotes",
    value: {
      "quotes.created": recorderOf("created"),
      "quotes.version-created": recorderOf("version-created"),
      "quotes.draft-updated": recorderOf("draft-updated"),
      "quotes.status-changed": recorderOf("status-changed"),
      "quotes.sent": recorderOf("sent"),
      "quotes.accepted": recorderOf("accepted"),
      "quotes.rejected": recorderOf("rejected"),
      "quotes.expired": recorderOf("expired"),
      "quotes.archived": recorderOf("archived"),
      "quotes.restored": recorderOf("restored"),
      "quotes.settings-changed": recorderOf("settings-changed"),
    },
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "share-links",
    value: {
      "share-links.created": recorderOf("created", "share-links"),
      "share-links.revoked": recorderOf("revoked", "share-links"),
    },
  });
}

export function forgetQuoteTraces(): void {
  audits.length = 0;
  received.length = 0;
}

export function sentEvents(): { name: string; payload: unknown }[] {
  return received.map(({ name, payload }) => ({ name, payload }));
}

type QuoteTable =
  | "quotes"
  | "quote_versions"
  | "quote_items"
  | "quote_settings"
  | "quote_answers"
  | "share_links"
  | "status_changes";

export async function refuseQuoteWrites(
  tables: readonly QuoteTable[] = [
    "quotes",
    "quote_versions",
    "quote_items",
    "quote_settings",
    "quote_answers",
    "share_links",
  ],
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_quotes_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  for (const table of tables) {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_quotes_write BEFORE INSERT OR UPDATE ON ${table}
       FOR EACH ROW EXECUTE FUNCTION refuse_quotes_write()`,
    );
  }
}

export async function refuseQuoteCommits(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_quotes_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this commit'; END $$`,
  );
  for (const table of [
    "quotes",
    "quote_versions",
    "quote_items",
    "quote_settings",
  ]) {
    await prisma.$executeRawUnsafe(
      `CREATE CONSTRAINT TRIGGER refuse_quotes_write
       AFTER INSERT OR UPDATE OR DELETE ON ${table}
       DEFERRABLE INITIALLY DEFERRED
       FOR EACH ROW EXECUTE FUNCTION refuse_quotes_write()`,
    );
  }
}

export async function allowQuoteWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_quotes_write() CASCADE",
  );
}

export async function refuseCommits(table: QuoteTable): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_quotes_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE CONSTRAINT TRIGGER refuse_quotes_commit AFTER INSERT OR UPDATE ON ${table}
     DEFERRABLE INITIALLY DEFERRED
     FOR EACH ROW EXECUTE FUNCTION refuse_quotes_write()`,
  );
}
