import { can } from "@/shared/lib/auth/permissions";
import type { PersonContext } from "@/shared/lib/auth/data-scope";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import type { CostValues } from "../contracts/cost.schemas";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "./catalog-client";

export interface SavedCosts {
  version: string | null;
  minMarginPercent: string | null;
  costs: ReadonlyMap<string, string>;
}

const NO_COSTS: SavedCosts = {
  version: null,
  minMarginPercent: null,
  costs: new Map(),
};

export interface CostAndMinimum {
  cost: string;
  minMarginPercent: string | null;
}

export function assertSeesCosts(context: PersonContext): void {
  if (!can(context, "catalog.view-costs")) {
    throw refusal("core.denied");
  }
}

async function costsOf(
  db: CatalogClient,
  { organizationId }: CatalogContext,
  variantIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await db.variantCost.findMany({
    where: { organizationId, variantId: { in: variantIds.filter(isId) } },
    select: { variantId: true, cost: true },
  });
  return new Map(
    rows.map(({ variantId, cost }) => [variantId, cost.toFixed()]),
  );
}

export async function readCosts(
  db: CatalogClient,
  context: PersonContext,
  variantIds: readonly string[],
): Promise<Map<string, string>> {
  assertSeesCosts(context);
  return costsOf(db, context, variantIds);
}

export async function readProductCosts(
  db: CatalogClient,
  context: PersonContext,
  productId: string,
): Promise<SavedCosts> {
  assertSeesCosts(context);
  if (!isId(productId)) {
    return NO_COSTS;
  }
  const { organizationId } = context;
  const margin = await db.productMargin.findFirst({
    where: { organizationId, productId },
    select: { minMarginPercent: true, updatedAt: true },
  });
  const costs = await db.variantCost.findMany({
    where: { organizationId, variant: { organizationId, productId } },
    select: { variantId: true, cost: true },
  });
  return {
    version: margin && recordVersion(margin.updatedAt),
    minMarginPercent: margin?.minMarginPercent?.toFixed() ?? null,
    costs: new Map(
      costs.map(({ variantId, cost }) => [variantId, cost.toFixed()]),
    ),
  };
}

// WHY: no check of catalog.view-costs, because a quote needs the verdict of a person who may not
// see the cost. Only margin-verdicts.ts calls it: marginVerdicts never gives a number away, and
// marginFacts checks the permission.
export async function costsForVerdicts(
  db: CatalogClient,
  context: CatalogContext,
  variantIds: readonly string[],
): Promise<Map<string, CostAndMinimum>> {
  const { organizationId } = context;
  const rows = await db.variantCost.findMany({
    where: { organizationId, variantId: { in: variantIds.filter(isId) } },
    select: {
      variantId: true,
      cost: true,
      variant: {
        select: {
          product: {
            select: { margin: { select: { minMarginPercent: true } } },
          },
        },
      },
    },
  });
  return new Map(
    rows.map(({ variantId, cost, variant }) => [
      variantId,
      {
        cost: cost.toFixed(),
        minMarginPercent:
          variant.product.margin?.minMarginPercent?.toFixed() ?? null,
      },
    ]),
  );
}

export async function hasCosts(
  db: CatalogClient,
  { organizationId }: CatalogContext,
): Promise<boolean> {
  return (await db.variantCost.count({ where: { organizationId } })) > 0;
}

export async function saveCosts(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
  { productId, minMarginPercent, variants }: CostValues,
): Promise<void> {
  await tx.variantCost.deleteMany({
    where: {
      organizationId,
      variantId: { in: variants.map(({ variantId }) => variantId) },
    },
  });
  await tx.variantCost.createMany({
    data: variants.flatMap(({ variantId, cost }) =>
      cost === null ? [] : [{ organizationId, variantId, cost }],
    ),
  });
  const { count } = await tx.productMargin.updateMany({
    where: { organizationId, productId },
    data: { minMarginPercent, updatedAt: new Date() },
  });
  if (count === 0) {
    await tx.productMargin.create({
      data: { organizationId, productId, minMarginPercent },
    });
  }
}
