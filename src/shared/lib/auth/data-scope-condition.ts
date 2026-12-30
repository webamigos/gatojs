import { Prisma } from "@/generated/prisma/client";
import { isPlainRecord } from "@/shared/lib/archive/rewrite-entries";

const NEGATIONS: readonly string[] = ["NOT", "not", "none", "isNot", "every"];
const OPERATORS_WITH_EMPTY_OBJECT: readonly string[] = [
  "some",
  "none",
  "isNot",
];
const OPERATOR_WITH_EMPTY_LIST = "in";
const RECORD_OPERATORS: readonly string[] = [
  "AND",
  "OR",
  "NOT",
  "is",
  "isNot",
  "some",
  "none",
  "every",
];
const TEXT_OPERATORS: readonly string[] = [
  "contains",
  "startsWith",
  "endsWith",
  "string_contains",
  "string_starts_with",
  "string_ends_with",
];
const MODE = "mode";
const PRISMA_NULLS: readonly unknown[] = [
  Prisma.DbNull,
  Prisma.JsonNull,
  Prisma.AnyNull,
];

// WHY: Prisma does not export the class of a field reference. This is the method it has.
function isFieldReference(value: object): boolean {
  return "_toGraphQLInputType" in value;
}

function isObject(value: unknown): value is object {
  return Object(value) === value;
}

function isKnownObject(value: object): boolean {
  return (
    value instanceof Date ||
    value instanceof Prisma.Decimal ||
    ArrayBuffer.isView(value) ||
    PRISMA_NULLS.includes(value) ||
    isFieldReference(value)
  );
}

function isRestrictingValue(value: unknown, operator: string): boolean {
  if (isObject(value)) {
    return isKnownObject(value);
  }
  return value === ""
    ? !TEXT_OPERATORS.includes(operator)
    : value !== undefined;
}

function isRestrictingRecord(
  record: Record<string, unknown>,
  operator: string,
  negated: boolean,
): boolean {
  const entries = Object.entries(record);
  if (entries.length === 0) {
    return !negated && OPERATORS_WITH_EMPTY_OBJECT.includes(operator);
  }
  // WHY: Prisma ignores a mode without another operator, but a record can have a column "mode".
  if (
    entries.every(([key]) => key === MODE) &&
    !RECORD_OPERATORS.includes(operator)
  ) {
    return false;
  }
  const negatedInside = negated || NEGATIONS.includes(operator);
  return entries.every(([key, value]) =>
    isRestriction(value, key, negatedInside),
  );
}

function isRestriction(
  value: unknown,
  operator: string,
  negated: boolean,
): boolean {
  if (Array.isArray(value)) {
    return value.length === 0
      ? !negated && operator === OPERATOR_WITH_EMPTY_LIST
      : value.every((item) => isRestriction(item, operator, negated));
  }
  return isPlainRecord(value)
    ? isRestrictingRecord(value, operator, negated)
    : isRestrictingValue(value, operator);
}

// WHY: Prisma drops an undefined or empty condition, and the query then returns every record.
export function isWholeCondition(condition: unknown): boolean {
  return (
    isPlainRecord(condition) && isRestrictingRecord(condition, "AND", false)
  );
}
