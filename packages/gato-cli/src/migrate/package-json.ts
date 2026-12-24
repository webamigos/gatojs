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

export function parsePackageJson(raw: string): PackageJson | null {
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function formatPackageJson(pkg: PackageJson, original: string): string {
  const indent = /^[ \t]+(?=")/m.exec(original)?.[0] ?? "  ";
  const end = original.endsWith("\n") ? "\n" : "";
  return `${JSON.stringify(pkg, null, indent)}${end}`;
}
