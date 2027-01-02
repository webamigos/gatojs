import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { jobs } from "../jobs";
import { createVersionCommand } from "../services/commands/create-version-command";
import { expireVersions } from "../services/expire-versions";
import {
  savedItem,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import { NOW, SAVED_AT, seedVersion } from "./quotes-fixture";
import { NORTHWIND_BUYER } from "./send-fixture";

export const VERSION_IN_WORK = {
  success: false,
  code: "quotes.version-in-work",
  error: "This quote already has a version in work",
};

export function madeVersion(versionNumber: number) {
  return { success: true, data: { versionNumber } };
}

export function makeVersion(
  { versionId }: { versionId: string },
  confirmation?: unknown,
) {
  return createVersionCommand({ versionId }, confirmation);
}

type VersionSeed = NonNullable<Parameters<typeof seedVersion>[3]>;
type ItemsSeed = NonNullable<Parameters<typeof seedVersion>[4]>;

const WAS_SENT = ["sent", "accepted", "rejected", "expired", "superseded"];

export async function seedNext(
  world: ApprovalWorld,
  { id }: { id: string },
  versionNumber: number,
  status: string,
  fields: VersionSeed = {},
  items?: ItemsSeed,
): Promise<SeededQuote> {
  const content = withinTheLimit(world);
  const versionId = await seedVersion(
    world.orgA,
    id,
    world.inA.standard,
    {
      ...content.version,
      createdById: world.marek.id,
      statusSince: SAVED_AT,
      versionNumber,
      status,
      ...(WAS_SENT.includes(status) && {
        sentAt: SAVED_AT,
        buyer: NORTHWIND_BUYER,
      }),
      ...fields,
    },
    items ?? content.items,
  );
  return { id, versionId };
}

export function typedBefore(
  world: ApprovalWorld,
  fields: ItemsSeed[number] = {},
): ItemsSeed[number] {
  return savedItem(world, null, {
    name: "Delivery",
    unitPrice: "50",
    net: "50",
    listPrice: null,
    priceListName: null,
    taxRateId: world.inA.reduced,
    taxRateName: "Reduced",
    taxPercent: "8.5",
    ...fields,
  });
}

export async function archiveVariant(id: string): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.productVariant.updateMany({
      where: { id },
      data: { archivedAt: SAVED_AT },
    }),
  );
}

export async function archiveProductOf(variantId: string): Promise<void> {
  await withoutTenantScope("test seed", async () => {
    const { productId } = await prisma.productVariant.findFirstOrThrow({
      where: { id: variantId },
      select: { productId: true },
    });
    await prisma.product.updateMany({
      where: { id: productId },
      data: { archivedAt: SAVED_AT },
    });
  });
}

export async function renameProductOf(
  variantId: string,
  name: string,
): Promise<void> {
  await withoutTenantScope("test seed", async () => {
    const { productId } = await prisma.productVariant.findFirstOrThrow({
      where: { id: variantId },
      select: { productId: true },
    });
    await prisma.product.updateMany({
      where: { id: productId },
      data: { name },
    });
  });
}

export async function takeOffLists(variantId: string): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.priceListItem.deleteMany({ where: { variantId } }),
  );
}

export async function changeTaxRate(
  id: string,
  data: { name?: string; percent?: string; archivedAt?: Date },
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.taxRate.updateMany({ where: { id }, data }),
  );
}

export async function setTimezone(
  organizationId: string,
  timezone: string,
): Promise<void> {
  await prisma.organization.update({
    where: { id: organizationId },
    data: { timezone },
  });
}

type JobRun = Partial<
  Pick<
    OrganizationJobContext,
    "timezone" | "actorUserId" | "serviceMode" | "signal" | "log"
  >
>;

function contextOf(
  organizationId: string,
  { timezone = "Europe/Warsaw", ...changes }: JobRun,
) {
  return {
    ...createTestJobContext({
      organizationId,
      timezone,
      enqueuedAt: new Date(),
    }),
    ...changes,
    organizationId,
  };
}

function inJobOf<T>(organizationId: string, run: () => Promise<T>): Promise<T> {
  return runInOrganizationScope(organizationId, () => runInJobScope(run));
}

export function runExpiry(
  organizationId: string,
  options: JobRun = {},
): Promise<{ expired: number }> {
  const context = contextOf(organizationId, options);
  return inJobOf(organizationId, () => expireVersions({}, context));
}

export function runDeclaredJob(organizationId: string): Promise<void> {
  const context = contextOf(organizationId, {});
  return inJobOf(organizationId, async () => {
    await jobs["quotes.expire-versions"].run({}, context);
  });
}

export const LAST_DAY = "2027-03-01";
export const LAST_MINUTE = new Date("2027-03-01T22:59:00.000Z");
export const MIDNIGHT = new Date("2027-03-01T23:00:00.000Z");

export async function seedManySent(
  { orgA, own }: ApprovalWorld,
  count: number,
): Promise<string[]> {
  const rows = Array.from({ length: count }, (_, index) => ({
    quoteId: `01a27925-0900-7000-8000-${String(index).padStart(12, "0")}`,
    versionId: `01a27925-0900-7000-9000-${String(index).padStart(12, "0")}`,
    number: `Q/${index + 1}/2026`,
  }));
  await withoutTenantScope("test seed", async () => {
    await prisma.quote.createMany({
      data: rows.map(({ quoteId, number }) => ({
        id: quoteId,
        organizationId: orgA,
        number,
        companyId: own.northwind,
        currency: "PLN",
      })),
    });
    await prisma.quoteVersion.createMany({
      data: rows.map(({ quoteId, versionId, number }) => ({
        id: versionId,
        organizationId: orgA,
        quoteId,
        quoteNumber: number,
        versionNumber: 1,
        status: "sent",
        sentAt: SAVED_AT,
        buyer: NORTHWIND_BUYER,
        validUntil: new Date(`${LAST_DAY}T00:00:00.000Z`),
        net: "1",
        tax: "0",
        gross: "1",
        createdAt: NOW,
      })),
    });
  });
  return rows.map(({ versionId }) => versionId);
}

export async function refuseChangesOf(
  versionId: string,
  comparison: "=" | "<=" = "=",
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_quotes_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'Northwind and Anna Nowak refuse this write'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_quotes_write BEFORE UPDATE ON quote_versions
     FOR EACH ROW WHEN (OLD.id ${comparison} '${versionId}'::uuid)
     EXECUTE FUNCTION refuse_quotes_write()`,
  );
}
