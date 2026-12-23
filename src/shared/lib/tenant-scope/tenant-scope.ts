import { Prisma } from "@/generated/prisma/client";
import {
  isOrganizationRelationWithin,
  isOrganizationValueWithin,
  isWherePinnedTo,
} from "./organization-scope-check";
import { ORGANIZATION_FIELD, isRecord } from "./organization-scope-model";

export { isModelQueryWithinOrganization } from "./organization-scope-check";
export { SCOPE_WRITABLE_IDENTITY_MODELS } from "./organization-scope-model";
export type {
  ScopeDataModel,
  ScopeField,
  ScopeRules,
} from "./organization-scope-model";
const UNGUARDED_MODELS: readonly string[] = ["Member", "Invitation"];

const WHERE_OPERATIONS: readonly string[] = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
];

const CREATE_MANY_OPERATIONS: readonly string[] = [
  "createMany",
  "createManyAndReturn",
];

export type TenantScopeViolation =
  | "missing-organization-filter"
  | "outside-job-organization"
  | "raw-query-in-job"
  | "outside-request-organization"
  | "raw-query-in-request";

function lowercaseFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function violationMessage(
  model: string,
  operation: string,
  violation: TenantScopeViolation,
): string {
  if (violation === "outside-job-organization") {
    return `${lowercaseFirst(model)}.${operation} outside job organization`;
  }
  if (violation === "raw-query-in-job") {
    return `${operation} is not allowed in an organization job`;
  }
  if (violation === "outside-request-organization") {
    return `${lowercaseFirst(model)}.${operation} is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).`;
  }
  if (violation === "raw-query-in-request") {
    return `${operation} is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.`;
  }
  return `Query ${model}.${operation} has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).`;
}

export class TenantScopeError extends Error {
  name = "TenantScopeError";
  readonly model: string;
  readonly operation: string;

  constructor(
    model: string,
    operation: string,
    violation: TenantScopeViolation = "missing-organization-filter",
  ) {
    super(violationMessage(model, operation, violation));
    this.model = model;
    this.operation = operation;
  }
}

export function findTenantScopedModels(
  scalarFieldsByModel: Record<string, readonly string[]>,
): string[] {
  return Object.entries(scalarFieldsByModel)
    .filter(
      ([model, fields]) =>
        fields.includes(ORGANIZATION_FIELD) &&
        !UNGUARDED_MODELS.includes(model),
    )
    .map(([model]) => model);
}

function readGeneratedScalarFields(): Record<string, readonly string[]> {
  const namespace: Record<string, unknown> = Prisma;
  return Object.fromEntries(
    Object.values(Prisma.ModelName).map((model) => {
      const fieldEnum = namespace[`${model}ScalarFieldEnum`];
      const fields = isRecord(fieldEnum) ? Object.keys(fieldEnum) : [];
      return [model, fields];
    }),
  );
}

const tenantScopedModels = new Set(
  findTenantScopedModels(readGeneratedScalarFields()),
);

export function isTenantScoped(model: string): boolean {
  return tenantScopedModels.has(model);
}

const modelsWithOrganizationColumn = new Set(
  Object.entries(readGeneratedScalarFields())
    .filter(([, fields]) => fields.includes(ORGANIZATION_FIELD))
    .map(([model]) => model),
);

export function hasOrganizationColumn(model: string): boolean {
  return modelsWithOrganizationColumn.has(model);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isPinnedOrganization(value: unknown): boolean {
  if (isNonEmptyString(value)) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  if (isNonEmptyString(value.equals)) {
    return true;
  }
  const values = value.in;
  return (
    Array.isArray(values) && values.length > 0 && values.every(isNonEmptyString)
  );
}

function isCompoundOrganizationSelector(key: string, value: unknown): boolean {
  return (
    key !== ORGANIZATION_FIELD &&
    key.split("_").includes(ORGANIZATION_FIELD) &&
    isRecord(value) &&
    isPinnedOrganization(value[ORGANIZATION_FIELD])
  );
}

function isScopedWhere(where: unknown): boolean {
  if (!isRecord(where)) {
    return false;
  }
  if (isPinnedOrganization(where[ORGANIZATION_FIELD])) {
    return true;
  }
  if (
    Object.entries(where).some(([key, value]) =>
      isCompoundOrganizationSelector(key, value),
    )
  ) {
    return true;
  }
  const { AND: and, OR: or } = where;
  if (Array.isArray(and) ? and.some(isScopedWhere) : isScopedWhere(and)) {
    return true;
  }
  return Array.isArray(or) && or.length > 0 && or.every(isScopedWhere);
}

function hasOrganization(data: unknown): boolean {
  return isRecord(data) && isNonEmptyString(data[ORGANIZATION_FIELD]);
}

export function isTenantScopeSatisfied(
  operation: string,
  args: unknown,
): boolean {
  if (!isRecord(args)) {
    return false;
  }
  if (WHERE_OPERATIONS.includes(operation)) {
    return isScopedWhere(args.where);
  }
  if (operation === "create") {
    return hasOrganization(args.data);
  }
  if (CREATE_MANY_OPERATIONS.includes(operation)) {
    const { data } = args;
    return Array.isArray(data)
      ? data.every(hasOrganization)
      : hasOrganization(data);
  }
  if (operation === "upsert") {
    return isScopedWhere(args.where) && hasOrganization(args.create);
  }
  return false;
}

const ORGANIZATION_RELATION = "organization";

function isPayloadWithin(payload: unknown, organizationId: string): boolean {
  if (Array.isArray(payload)) {
    return payload.every((entry) => isPayloadWithin(entry, organizationId));
  }
  if (!isRecord(payload)) {
    return true;
  }
  return Object.entries(payload).every(([key, value]) => {
    if (key === ORGANIZATION_FIELD) {
      return isOrganizationValueWithin(value, organizationId);
    }
    if (key === ORGANIZATION_RELATION) {
      return isOrganizationRelationWithin(value, organizationId);
    }
    return isPayloadWithin(value, organizationId);
  });
}

function isCreatedWithin(data: unknown, organizationId: string): boolean {
  return (
    isRecord(data) &&
    data[ORGANIZATION_FIELD] === organizationId &&
    isPayloadWithin(data, organizationId)
  );
}

function isCreateManyWithin(data: unknown, organizationId: string): boolean {
  const rows = Array.isArray(data) ? data : [data];
  return rows.every((row) => isCreatedWithin(row, organizationId));
}

function isUpsertWithin(
  args: Record<string, unknown>,
  organizationId: string,
): boolean {
  return (
    isWherePinnedTo(args.where, organizationId, ORGANIZATION_FIELD) &&
    isCreatedWithin(args.create, organizationId) &&
    isPayloadWithin(args.update, organizationId)
  );
}

export function isWithinOrganization(
  operation: string,
  args: unknown,
  organizationId: string,
): boolean {
  if (!isRecord(args)) {
    return false;
  }
  if (WHERE_OPERATIONS.includes(operation)) {
    return (
      isWherePinnedTo(args.where, organizationId, ORGANIZATION_FIELD) &&
      isPayloadWithin(args.data, organizationId)
    );
  }
  if (operation === "create") {
    return isCreatedWithin(args.data, organizationId);
  }
  if (CREATE_MANY_OPERATIONS.includes(operation)) {
    return isCreateManyWithin(args.data, organizationId);
  }
  if (operation === "upsert") {
    return isUpsertWithin(args, organizationId);
  }
  return false;
}
