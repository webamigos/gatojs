import { isRecord } from "@/shared/lib/tenant-scope/organization-scope-model";

// WHY: a date, a decimal or a Prisma null type is a value, and a copy of its entries loses it.
// The prototype chain is compared by length, because another realm has its own Object.prototype.
export function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

export function rewriteEntries(
  value: unknown,
  rewrite: (key: string, entry: unknown) => unknown,
): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, rewrite(key, entry)]),
  );
}

export function rewriteEach(
  value: unknown,
  rewrite: (entry: unknown) => unknown,
): unknown {
  return Array.isArray(value)
    ? value.map((entry) => rewrite(entry))
    : rewrite(value);
}
