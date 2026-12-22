import {
  ORGANIZATION_MODEL,
  type ScopeCheck,
  type ScopeField,
  pinFieldOf,
  readField,
} from "./organization-scope-model";

const REPLACING_OPERATIONS: readonly string[] = ["connect", "connectOrCreate"];

// WHY: "set" detaches every row it does not list, and a one-to-one relation detaches the row it
// had. From a row without an organization, such as a user, those can be rows of any organization.
function operationsDetachingTarget(
  relation: ScopeField,
  isNewRow: boolean,
): readonly string[] {
  const keepsAttachedRow =
    isNewRow || relation.isList === true || relation.holdsForeignKey === true;
  return keepsAttachedRow
    ? ["set"]
    : ["set", "create", ...REPLACING_OPERATIONS];
}

// WHY: Prisma first clears the foreign key on the row that already points at the connected one,
// and that row can belong to any organization.
function operationsDetachingSibling(relation: ScopeField): readonly string[] {
  const hasNoSiblingToDetach =
    relation.opposite?.isList === true ||
    relation.opposite?.holdsForeignKey === true;
  return hasNoSiblingToDetach ? [] : REPLACING_OPERATIONS;
}

function hasOrganization(check: ScopeCheck, model: string): boolean {
  return pinFieldOf(check, model) !== undefined;
}

// WHY: a row belongs to an organization through organizationId only, so a relation to Organization
// by another key says nothing about the owner of the rows it links.
function isSourceOwner(
  check: ScopeCheck,
  source: string,
  relation: ScopeField,
): boolean {
  return source === ORGANIZATION_MODEL
    ? relation.opposite?.holdsOrganizationKey === true
    : hasOrganization(check, source);
}

function isTargetOwner(check: ScopeCheck, relation: ScopeField): boolean {
  return relation.type === ORGANIZATION_MODEL
    ? relation.holdsOrganizationKey === true
    : hasOrganization(check, relation.type);
}

function detachingOperations(
  check: ScopeCheck,
  source: string,
  relation: ScopeField,
  isNewRow: boolean,
): readonly string[] {
  const canLoseTarget =
    hasOrganization(check, relation.type) &&
    !isSourceOwner(check, source, relation);
  const canLoseSibling =
    hasOrganization(check, source) && !isTargetOwner(check, relation);
  return [
    ...(canLoseTarget ? operationsDetachingTarget(relation, isNewRow) : []),
    ...(canLoseSibling ? operationsDetachingSibling(relation) : []),
  ];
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
  return (
    !isChecked ||
    detachingOperations(check, source, relation, isNewRow).every(
      (operation) => readField(value, operation) === undefined,
    )
  );
}
