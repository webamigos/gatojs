import {
  ORGANIZATION_MODEL,
  type ScopeCheck,
  type ScopeField,
  pinFieldOf,
  readField,
} from "./organization-scope-model";

const REPLACING_OPERATIONS: readonly string[] = ["connect", "connectOrCreate"];

function usesAny(value: unknown, operations: readonly string[]): boolean {
  return operations.some(
    (operation) => readField(value, operation) !== undefined,
  );
}

// WHY: "set" detaches every row it does not list, and a one-to-one relation detaches the row it
// had. From a row without an organization, such as a user, those can be rows of any organization.
function detachesTarget(
  relation: ScopeField,
  value: unknown,
  isNewRow: boolean,
): boolean {
  const keepsAttachedRow =
    isNewRow || relation.isList === true || relation.holdsForeignKey === true;
  return (
    usesAny(value, ["set"]) ||
    (!keepsAttachedRow && usesAny(value, ["create", ...REPLACING_OPERATIONS]))
  );
}

// WHY: Prisma first clears the foreign key on the row that already points at the connected one,
// and that row can belong to any organization.
function detachesSibling(relation: ScopeField, value: unknown): boolean {
  const hasNoSiblingToDetach =
    relation.opposite?.isList === true ||
    relation.opposite?.holdsForeignKey === true;
  return !hasNoSiblingToDetach && usesAny(value, REPLACING_OPERATIONS);
}

function hasOrganization(check: ScopeCheck, model: string): boolean {
  return pinFieldOf(check, model) !== undefined;
}

// WHY: a row belongs to an organization through organizationId only, so a relation to Organization
// by another key can link rows of two organizations, whichever side holds that key.
function hasSameOwner(
  check: ScopeCheck,
  source: string,
  relation: ScopeField,
): boolean {
  if (source === ORGANIZATION_MODEL) {
    return relation.opposite?.holdsOrganizationKey === true;
  }
  if (relation.type === ORGANIZATION_MODEL) {
    return relation.holdsOrganizationKey === true;
  }
  return (
    hasOrganization(check, source) && hasOrganization(check, relation.type)
  );
}

export function isDetachWithin(
  check: ScopeCheck,
  source: string,
  relation: ScopeField,
  value: unknown,
  isNewRow: boolean,
): boolean {
  const isChecked =
    check.rules === "request" ||
    [source, relation.type].includes(ORGANIZATION_MODEL);
  if (!isChecked || hasSameOwner(check, source, relation)) {
    return true;
  }
  const canLoseTarget =
    hasOrganization(check, relation.type) &&
    detachesTarget(relation, value, isNewRow);
  const canLoseSibling =
    hasOrganization(check, source) && detachesSibling(relation, value);
  return !canLoseTarget && !canLoseSibling;
}
