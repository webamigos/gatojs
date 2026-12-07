import { compareVersions } from "../update/version.js";

const COMPARATOR =
  /^(>=|<=|>|<|=|\^|~)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

type Bound = { operator: ">=" | ">" | "<=" | "<"; version: string };

function upperBound(operator: string, parts: number[]): string | null {
  const [major, minor, patch] = parts;
  if (operator === "~") {
    return `${major}.${minor + 1}.0`;
  }
  if (operator !== "^") {
    return null;
  }
  if (major > 0) {
    return `${major + 1}.0.0`;
  }
  return minor > 0 ? `0.${minor + 1}.0` : `0.0.${patch + 1}`;
}

function boundsOf(comparator: string): Bound[] | null {
  const match = COMPARATOR.exec(comparator);
  if (!match) {
    return null;
  }
  const operator = match[1] ?? "=";
  const parts = [match[2], match[3], match[4]].map(Number);
  const version = parts.join(".");
  if (operator === "^" || operator === "~") {
    const upper = upperBound(operator, parts) as string;
    return [
      { operator: ">=", version },
      { operator: "<", version: upper },
    ];
  }
  if (operator === "=") {
    return [
      { operator: ">=", version },
      { operator: "<=", version },
    ];
  }
  return [{ operator: operator as Bound["operator"], version }];
}

function parseRange(range: string): Bound[] | null {
  const comparators = range.trim().split(/\s+/);
  const bounds: Bound[] = [];
  for (const comparator of comparators) {
    const parsed = boundsOf(comparator);
    if (!parsed) {
      return null;
    }
    bounds.push(...parsed);
  }
  return bounds;
}

export function isValidCoreRange(range: string): boolean {
  return parseRange(range) !== null;
}

function holds(bound: Bound, version: string): boolean {
  const order = compareVersions(version, bound.version);
  switch (bound.operator) {
    case ">=":
      return order >= 0;
    case ">":
      return order > 0;
    case "<=":
      return order <= 0;
    case "<":
      return order < 0;
  }
}

export function satisfiesCoreRange(version: string, range: string): boolean {
  const bounds = parseRange(range);
  if (!bounds) {
    throw new Error(`Invalid core range: ${range}`);
  }
  return bounds.every((bound) => holds(bound, version));
}

export function assertCoreSatisfies(
  manifests: { name: string; requiresCore?: string }[],
  coreVersion: string,
): void {
  for (const { name, requiresCore } of manifests) {
    if (
      requiresCore !== undefined &&
      !satisfiesCoreRange(coreVersion, requiresCore)
    ) {
      throw new Error(
        `module ${name} requires core ${requiresCore}, installed ${coreVersion}`,
      );
    }
  }
}
