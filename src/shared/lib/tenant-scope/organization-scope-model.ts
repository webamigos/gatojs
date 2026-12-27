export interface RelationFacts {
  isList: boolean;
  holdsForeignKey: boolean;
  holdsOrganizationKey: boolean;
}

export interface ScopeField extends Partial<RelationFacts> {
  name: string;
  kind: string;
  type: string;
  relationName?: string;
  isOptional?: boolean;
  opposite?: RelationFacts;
}

export type ScopeRules = "job" | "request";

export type ScopeDataModel = Readonly<
  Record<string, { fields: readonly ScopeField[] }>
>;

export const SCOPE_WRITABLE_IDENTITY_MODELS: readonly string[] = [];

export const ORGANIZATION_FIELD = "organizationId";
export const ORGANIZATION_MODEL = "Organization";
export const ORGANIZATION_ID_FIELD = "id";
const IDENTITY_MODELS: readonly string[] = ["User", "Session", "Account"];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readField(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

export function entriesOf(value: unknown): [string, unknown][] {
  return Object.entries(isRecord(value) ? value : {});
}

export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

type ScopeModelKind =
  "organization" | "tenant" | "identity" | "other" | "unknown";

const PIN_FIELD_BY_KIND: Readonly<Partial<Record<ScopeModelKind, string>>> = {
  organization: ORGANIZATION_ID_FIELD,
  tenant: ORGANIZATION_FIELD,
};

export interface ScopeCheck {
  dataModel: ScopeDataModel;
  organizationId: string;
  rules: ScopeRules;
}

function isReadOnlyIdentityModel(model: string): boolean {
  return (
    IDENTITY_MODELS.includes(model) &&
    !SCOPE_WRITABLE_IDENTITY_MODELS.includes(model)
  );
}

export function fieldsOf(
  check: ScopeCheck,
  model: string,
): readonly ScopeField[] {
  return check.dataModel[model]?.fields ?? [];
}

export function modelKind(check: ScopeCheck, model: string): ScopeModelKind {
  const fields = fieldsOf(check, model);
  if (fields.length === 0) {
    return "unknown";
  }
  if (model === ORGANIZATION_MODEL) {
    return "organization";
  }
  if (fields.some((field) => field.name === ORGANIZATION_FIELD)) {
    return "tenant";
  }
  if (check.rules === "job" && isReadOnlyIdentityModel(model)) {
    return "identity";
  }
  return "other";
}

export function relationFieldOf(
  check: ScopeCheck,
  model: string,
  key: string,
): ScopeField | undefined {
  return fieldsOf(check, model).find(
    (field) => field.name === key && field.kind === "object",
  );
}

export function pinFieldOf(
  check: ScopeCheck,
  model: string,
): string | undefined {
  return PIN_FIELD_BY_KIND[modelKind(check, model)];
}
