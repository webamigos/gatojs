import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { SAVED_AT } from "./catalog-fixture";

export const COST_CURRENCY_LOCKED = {
  success: false,
  code: "catalog.cost-currency-locked",
  error: "The currency cannot change while products have costs",
};
export const COST_CURRENCY_NEEDED = {
  success: false,
  code: "catalog.cost-currency-needed",
  error: "Choose the currency of costs first.",
};
export const COSTS_DENIED = { name: "DomainError", code: "core.denied" };

interface SeededCosts {
  minimum?: string | null;
  costs?: [variantId: string, cost: string][];
}

// WHY: the row of the lowest margin carries the version of all costs of a product, so it is there
// also without a margin.
export async function seedCosts(
  organizationId: string,
  productId: string,
  { minimum = null, costs = [] }: SeededCosts,
): Promise<void> {
  const saved = { organizationId, createdAt: SAVED_AT, updatedAt: SAVED_AT };
  await withoutTenantScope("test seed", async () => {
    await prisma.productMargin.create({
      data: { ...saved, productId, minMarginPercent: minimum },
    });
    await prisma.variantCost.createMany({
      data: costs.map(([variantId, cost]) => ({ ...saved, variantId, cost })),
    });
  });
}

export async function storedCosts(
  organizationId: string,
): Promise<Record<string, string>> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.variantCost.findMany({ where: { organizationId } }),
  );
  return Object.fromEntries(
    rows.map(({ variantId, cost }) => [variantId, cost.toString()]),
  );
}

export async function storedMinimum(productId: string): Promise<string | null> {
  const row = await withoutTenantScope("test assertion", () =>
    prisma.productMargin.findFirst({ where: { productId } }),
  );
  return row?.minMarginPercent?.toString() ?? null;
}

export const SECRETS = {
  cost: "7331.4242",
  minimum: "37.91",
  defaultMinimum: "41.73",
};

const SECRET_TEXTS = [
  /(?<!\d)7[\s,.']?331[.,]42/,
  /(?<![\d:])37[.,]91(?!\d)/,
  /(?<![\d:])41[.,]73(?!\d)/,
];

const NOT_SENT = new Set(["type", "_owner", "_store", "_debugInfo"]);

function partsOf(value: object): unknown[] {
  if (value instanceof Map || value instanceof Set) {
    return [...value];
  }
  const isElement = "$$typeof" in value;
  return Object.getOwnPropertyNames(value)
    .filter((key) => !isElement || !NOT_SENT.has(key))
    .flatMap((key) => [key, (value as Record<string, unknown>)[key]]);
}

function collectTexts(value: unknown, seen: Set<unknown>): string[] {
  if (value === null || typeof value !== "object") {
    return typeof value === "function" ? [] : [String(value)];
  }
  if (seen.has(value)) {
    return [];
  }
  seen.add(value);
  if (Prisma.Decimal.isDecimal(value)) {
    return [value.toString()];
  }
  return partsOf(value).flatMap((part) => collectTexts(part, seen));
}

// WHY: unlike JSON it also reads a Map, a Decimal, an error and the props of every React element,
// and each object only once, because elements share large ones.
export function wholeText(value: unknown): string {
  return collectTexts(value, new Set()).join("\n");
}

export function secretsIn(text: string): string[] {
  return SECRET_TEXTS.flatMap((secret) => text.match(secret)?.[0] ?? []);
}
