export type PackageJson = Record<string, unknown>;

export interface PackageJsonMigration {
  pkg: PackageJson;
  changed: boolean;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}
