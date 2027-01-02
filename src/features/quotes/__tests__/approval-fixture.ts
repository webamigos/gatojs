import { expect } from "vitest";
import { seedSettings } from "@/features/catalog/__tests__/catalog-fixture";
import { seedCosts } from "@/features/catalog/__tests__/costs-fixture";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { createUser } from "@/test/integration/database";
import type { ChangeStatusInput } from "../contracts/change-status.schemas";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import {
  audits,
  createQuotesWorld,
  received,
  SAVED_AT,
  seedPriceList,
  seedProduct,
  seedQuote,
  storedQuotes,
  type QuotesWorld,
} from "./quotes-fixture";

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const APPROVAL_NEEDED = refused(
  "quotes.approval-needed",
  "This quote needs an approval",
);
export const APPROVAL_NOT_NEEDED = refused(
  "quotes.approval-not-needed",
  "This quote does not need an approval",
);
export const OWN_APPROVAL = refused(
  "quotes.own-approval",
  "You cannot approve your own quote",
);
export const NOT_AUTHOR = refused(
  "quotes.not-author",
  "Only the author of the quote can do this",
);
export const PRICES_CHANGED = refused(
  "quotes.prices-changed",
  "Prices have changed since you saved. Check the amounts",
);
export const REASON_REQUIRED = refused(
  "workflows.reason-required",
  "Enter a reason",
);
export const STATUS_CHANGED = refused(
  "workflows.status-changed",
  "The status has changed in the meantime. Check it and try again",
);
export const ROUND_CHANGED = refused(
  "workflows.record-changed",
  "The record has changed in the meantime. Check it and try again",
);
export const NOT_ALLOWED = refused(
  "workflows.transition-not-allowed",
  "This change is not possible in the current status",
);
export const IMPERSONATION_BLOCKED = refused(
  "core.impersonation-blocked",
  "This action is not available while you act as another user. Return to your own account first.",
);

interface Member {
  id: string;
  role: "user";
}

interface Goods {
  x: string;
  y: string;
  z: string;
  unlisted: string;
  costly: string;
  salesList: string;
}

// WHY: the people and products of the acceptance criteria. Marek is S, Teresa is T, Hanna is H.
// X costs 50 and Y costs 79, both sold for 100, and Z has no cost.
export interface ApprovalWorld extends QuotesWorld {
  teresa: Member;
  hanna: Member;
  arek: Member;
  goods: Goods;
}

async function addMember(
  organizationId: string,
  name: string,
  role: string,
): Promise<Member> {
  const { id } = await createUser({ email: `${name}@example.com` });
  await prisma.member.create({
    data: { organizationId, userId: id, role, createdAt: SAVED_AT },
  });
  return { id, role: "user" };
}

async function seedGoods({ orgA, inA }: QuotesWorld): Promise<Goods> {
  const seed = async (
    code: string,
    cost: string | null,
    minimum: string | null = null,
  ) => {
    const { id, variantIds } = await seedProduct(orgA, inA, code, [{ code }]);
    const [variantId = ""] = variantIds;
    if (cost !== null) {
      await seedCosts(orgA, id, { minimum, costs: [[variantId, cost]] });
    }
    return variantId;
  };
  const x = await seed("GOODS-X", "50");
  const y = await seed("GOODS-Y", "79");
  const z = await seed("GOODS-Z", null);
  const unlisted = await seed("GOODS-U", "50");
  const costly = await seed("GOODS-C", "7331.4242", "37.91");
  return {
    x,
    y,
    z,
    unlisted,
    costly,
    salesList: await seedPriceList(orgA, "Sales", {
      prices: [
        [x, "0", "100"],
        [y, "0", "100"],
        [z, "0", "100"],
        [costly, "0", "9000"],
      ],
    }),
  };
}

export async function seedQuoteSettings(
  organizationId: string,
  fields: Partial<Prisma.QuoteSettingsUncheckedCreateInput> = {},
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.quoteSettings.create({
      data: {
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        maxDiscountPercent: "10",
        ...fields,
        organizationId,
      },
    }),
  );
}

export async function changeQuoteSettings(
  organizationId: string,
  data: Prisma.QuoteSettingsUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.quoteSettings.updateMany({ where: { organizationId }, data }),
  );
}

export async function createApprovalWorld(): Promise<ApprovalWorld> {
  const world = await createQuotesWorld();
  await seedSettings(world.orgA, { defaultMinMarginPercent: "20" });
  await seedQuoteSettings(world.orgA);
  return {
    ...world,
    teresa: await addMember(world.orgA, "teresa", "member"),
    hanna: await addMember(world.orgA, "hanna", "head"),
    arek: await addMember(world.orgA, "arek", "approver"),
    goods: await seedGoods(world),
  };
}

export interface SeededQuote {
  id: string;
  versionId: string;
}

type QuoteSeed = NonNullable<Parameters<typeof seedQuote>[3]>;
type ItemSeed = NonNullable<QuoteSeed["items"]>[number];
type VersionSeed = NonNullable<QuoteSeed["version"]>;

export function savedItem(
  { inA }: ApprovalWorld,
  variantId: string | null,
  fields: ItemSeed = {},
): ItemSeed {
  return {
    variantId,
    listPrice: "100",
    priceListName: "Sales",
    unitPrice: "100",
    net: "100",
    taxRateId: inA.standard,
    taxRateName: "Standard",
    taxPercent: "23",
    ...fields,
  };
}

interface Content {
  version: VersionSeed;
  items: ItemSeed[];
}

export function withinTheLimit(world: ApprovalWorld): Content {
  return {
    version: { net: "90", tax: "20.7", gross: "110.7" },
    items: [
      savedItem(world, world.goods.x, { discountPercent: "10", net: "90" }),
    ],
  };
}

export function aboveTheLimit(world: ApprovalWorld): Content {
  return {
    version: {
      net: "89.99",
      tax: "20.7",
      gross: "110.69",
      approvalReasons: ["discount"],
    },
    items: [
      savedItem(world, world.goods.x, {
        discountPercent: "10.01",
        net: "89.99",
      }),
    ],
  };
}

export function seedDraft(
  world: ApprovalWorld,
  { version, items }: Content,
  fields: VersionSeed = {},
  number = "Q/1/2027",
): Promise<SeededQuote> {
  return seedQuote(world.orgA, world.own, number, {
    quote: { ownerId: world.marek.id },
    version: { createdById: world.marek.id, ...version, ...fields },
    items,
  });
}

export function seedPending(
  world: ApprovalWorld,
  fields: VersionSeed = {},
  number?: string,
): Promise<SeededQuote> {
  return seedDraft(
    world,
    aboveTheLimit(world),
    {
      status: "pending_approval",
      statusSince: SAVED_AT,
      submittedById: world.marek.id,
      submittedAt: SAVED_AT,
      ...fields,
    },
    number,
  );
}

export async function storedVersion(versionId: string) {
  const { net, tax, gross, ...version } = await withoutTenantScope(
    "test assertion",
    () => prisma.quoteVersion.findFirstOrThrow({ where: { id: versionId } }),
  );
  return {
    ...version,
    net: net.toFixed(),
    tax: tax.toFixed(),
    gross: gross.toFixed(),
  };
}

export async function versionOnPage(versionId: string): Promise<string> {
  return (await storedVersion(versionId)).updatedAt.toISOString();
}

export function historyOf(versionId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      where: { recordId: versionId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        workflow: true,
        transition: true,
        fromStatus: true,
        toStatus: true,
        reason: true,
        actorUserId: true,
      },
    }),
  );
}

type Change = ChangeStatusInput["transition"];

const STATUS_BEFORE: Record<Change, string> = {
  confirm: "draft",
  submit: "draft",
  approve: "pending_approval",
  return: "pending_approval",
  withdraw: "pending_approval",
  reopen: "approved",
};

export async function change(
  { versionId }: SeededQuote,
  transition: Change,
  fields: object = {},
  confirmation?: unknown,
) {
  return changeStatusCommand(
    {
      recordId: versionId,
      transition,
      from: STATUS_BEFORE[transition],
      version: await versionOnPage(versionId),
      ...fields,
    },
    confirmation,
  );
}

export async function roundOnPage({
  id,
}: SeededQuote): Promise<string | undefined> {
  const offered = await getStatusChangesQuery(id);
  return offered.find(({ name }) => name === "approve")?.approval?.round;
}

export async function setListPrice(
  variantId: string,
  unitPrice: string,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.priceListItem.updateMany({
      where: { variantId },
      data: { unitPrice },
    }),
  );
}

export async function storedEverything() {
  return {
    ...(await storedQuotes()),
    history: await withoutTenantScope("test assertion", () =>
      prisma.statusChange.findMany({ orderBy: { id: "asc" } }),
    ),
  };
}

export async function expectNothingMoves(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedEverything();
  expect(await attempt()).toEqual(refusal);
  expect(await storedEverything()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}
