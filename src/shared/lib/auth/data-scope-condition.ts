import { Prisma } from "@/generated/prisma/client";
import { isPlainRecord } from "@/shared/lib/archive/rewrite-entries";

const NEGATIONS: readonly string[] = ["NOT", "not", "none", "isNot", "every"];
const OPERATORS_WITH_EMPTY_OBJECT: readonly string[] = [
  "some",
  "none",
  "isNot",
];
const OPERATOR_WITH_EMPTY_LIST = "in";
const PRISMA_NULLS: readonly unknown[] = [
  Prisma.DbNull,
  Prisma.JsonNull,
  Prisma.AnyNull,
];

interface Position {
  operator?: string;
  negated: boolean;
}

// WHY: Prisma reads an unknown object without keys, such as a promise or Prisma.skip, as no
// condition, so only the known values without keys pass.
function isValue(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return value !== undefined && typeof value !== "function";
  }
  return (
    value instanceof Date ||
    ArrayBuffer.isView(value) ||
    PRISMA_NULLS.includes(value) ||
    Object.keys(value).length > 0
  );
}

function isRestriction(
  value: unknown,
  { operator = "", negated }: Position,
): boolean {
  const negatedInside = negated || NEGATIONS.includes(operator);
  if (Array.isArray(value)) {
    return value.length === 0
      ? !negated && operator === OPERATOR_WITH_EMPTY_LIST
      : value.every((item) => isRestriction(item, { negated: negatedInside }));
  }
  if (!isPlainRecord(value)) {
    return isValue(value);
  }
  const entries = Object.entries(value);
  return entries.length === 0
    ? !negated && OPERATORS_WITH_EMPTY_OBJECT.includes(operator)
    : entries.every(([key, entry]) =>
        isRestriction(entry, { operator: key, negated: negatedInside }),
      );
}

// WHY: Prisma drops an undefined or empty condition, and the query then returns every record.
export function isWholeCondition(condition: unknown): boolean {
  return (
    isPlainRecord(condition) && isRestriction(condition, { negated: false })
  );
}
