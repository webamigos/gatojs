import { isRecord } from "@/shared/lib/tenant-scope/organization-scope-model";

export function rewriteEntries(
  value: unknown,
  rewrite: (key: string, entry: unknown) => unknown,
): unknown {
  if (!isRecord(value)) {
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
