type Version = [number, number, number];

const COMPARATOR = /^(>=|<=|>|<|=|\^|~)?(\d+)\.(\d+)\.(\d+)$/;

function parseVersion(text: string): Version | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compare(left: Version, right: Version): number {
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

function caretCeiling([major, minor, patch]: Version): Version {
  if (major > 0) {
    return [major + 1, 0, 0];
  }
  return minor > 0 ? [0, minor + 1, 0] : [0, 0, patch + 1];
}

function holds(operator: string, bound: Version, version: Version): boolean {
  const order = compare(version, bound);
  switch (operator) {
    case ">=":
      return order >= 0;
    case ">":
      return order > 0;
    case "<=":
      return order <= 0;
    case "<":
      return order < 0;
    case "~":
      return order >= 0 && compare(version, [bound[0], bound[1] + 1, 0]) < 0;
    case "^":
      return order >= 0 && compare(version, caretCeiling(bound)) < 0;
    default:
      return order === 0;
  }
}

function comparatorHolds(comparator: string, version: Version): boolean {
  const match = COMPARATOR.exec(comparator);
  if (!match) {
    return false;
  }
  const bound: Version = [Number(match[2]), Number(match[3]), Number(match[4])];
  return holds(match[1] ?? "=", bound, version);
}

export function satisfiesCoreRange(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  if (parsed === null) {
    return false;
  }
  return range
    .trim()
    .split(/\s+/)
    .every((comparator) => comparatorHolds(comparator, parsed));
}
