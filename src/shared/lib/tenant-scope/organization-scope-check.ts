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
  opposite?: RelationFacts;
}

export type ScopeRules = "job" | "request";

export type ScopeDataModel = Readonly<
  Record<string, { fields: readonly ScopeField[] }>
>;

export const SCOPE_WRITABLE_IDENTITY_MODELS: readonly string[] = [];

export const ORGANIZATION_FIELD = "organizationId";
const ORGANIZATION_MODEL = "Organization";
const ORGANIZATION_ID_FIELD = "id";
const COUNT_KEY = "_count";
const NEGATION_KEY = "NOT";
const NEGATED_RELATION_OPERATOR = "isNot";
const RELATION_OPERATORS: readonly string[] = [
  "is",
  NEGATED_RELATION_OPERATOR,
  "some",
  "every",
  "none",
];
const REPLACING_OPERATIONS: readonly string[] = ["connect", "connectOrCreate"];
const IDENTITY_MODELS: readonly string[] = ["User", "Session", "Account"];
const IDENTITY_RELATION_OPERATIONS: readonly string[] = [
  "connect",
  "disconnect",
];

const READ_OPERATIONS: readonly string[] = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
];

const WHERE_WRITE_OPERATIONS: readonly string[] = [
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
];

const CREATE_MANY_OPERATIONS: readonly string[] = [
  "createMany",
  "createManyAndReturn",
];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readField(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function entriesOf(value: unknown): [string, unknown][] {
  return isRecord(value) ? Object.entries(value) : [];
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

export function isPinnedFilterTo(
  value: unknown,
  organizationId: string,
): boolean {
  if (typeof value === "string") {
    return value === organizationId;
  }
  if (!isRecord(value)) {
    return false;
  }
  if ("equals" in value) {
    return value.equals === organizationId;
  }
  const values = value.in;
  return (
    Array.isArray(values) &&
    values.length > 0 &&
    values.every((entry) => entry === organizationId)
  );
}

function isCompoundSelectorPinnedTo(
  key: string,
  value: unknown,
  organizationId: string,
  pinField: string,
): boolean {
  return (
    key !== pinField &&
    key.split("_").includes(pinField) &&
    isRecord(value) &&
    isPinnedFilterTo(value[pinField], organizationId)
  );
}

export function isWherePinnedTo(
  where: unknown,
  organizationId: string,
  pinField: string,
): boolean {
  if (!isRecord(where)) {
    return false;
  }
  if (isPinnedFilterTo(where[pinField], organizationId)) {
    return true;
  }
  if (
    Object.entries(where).some(([key, value]) =>
      isCompoundSelectorPinnedTo(key, value, organizationId, pinField),
    )
  ) {
    return true;
  }
  const pinned = (part: unknown) =>
    isWherePinnedTo(part, organizationId, pinField);
  const { AND: and, OR: or } = where;
  if (Array.isArray(and) ? and.some(pinned) : pinned(and)) {
    return true;
  }
  return Array.isArray(or) && or.length > 0 && or.every(pinned);
}

export function isOrganizationValueWithin(
  value: unknown,
  organizationId: string,
): boolean {
  if (isRecord(value) && "set" in value) {
    return value.set === organizationId;
  }
  return isPinnedFilterTo(value, organizationId);
}

export function isOrganizationRelationWithin(
  value: unknown,
  organizationId: string,
): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return (
    keys.length === 1 &&
    isRecord(value.connect) &&
    value.connect.id === organizationId
  );
}

type ScopeModelKind =
  "organization" | "tenant" | "identity" | "other" | "unknown";

const PIN_FIELD_BY_KIND: Readonly<Partial<Record<ScopeModelKind, string>>> = {
  organization: ORGANIZATION_ID_FIELD,
  tenant: ORGANIZATION_FIELD,
};

interface ScopeCheck {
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

function fieldsOf(check: ScopeCheck, model: string): readonly ScopeField[] {
  return check.dataModel[model]?.fields ?? [];
}

function modelKind(check: ScopeCheck, model: string): ScopeModelKind {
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

function relationFieldOf(
  check: ScopeCheck,
  model: string,
  key: string,
): ScopeField | undefined {
  return fieldsOf(check, model).find(
    (field) => field.name === key && field.kind === "object",
  );
}

function pinFieldOf(check: ScopeCheck, model: string): string | undefined {
  return PIN_FIELD_BY_KIND[modelKind(check, model)];
}

// WHY: the target model can have a relation named like an operator. On a list the key is always
// the operator; elsewhere the text alone does not tell which one is meant, so both are checked.
function operatorConditions(
  check: ScopeCheck,
  relation: ScopeField,
  key: string,
  value: unknown,
): unknown[] {
  const asOperator =
    key === NEGATED_RELATION_OPERATOR ? { [NEGATION_KEY]: value } : value;
  const isAmbiguous =
    relation.isList !== true &&
    relationFieldOf(check, relation.type, key) !== undefined;
  return isAmbiguous ? [asOperator, { [key]: value }] : [asOperator];
}

function relationConditions(
  check: ScopeCheck,
  relation: ScopeField,
  filter: unknown,
): unknown[] {
  return listOf(filter)
    .flatMap(entriesOf)
    .flatMap(([key, value]) =>
      RELATION_OPERATORS.includes(key)
        ? operatorConditions(check, relation, key, value)
        : [{ [key]: value }],
    );
}

// WHY: a key that is not a field (AND, OR, NOT, a compound selector) holds conditions on the same
// model, so walking it as one leaves no unchecked condition.
function isFilterConditionWithin(
  check: ScopeCheck,
  model: string,
  [key, value]: [string, unknown],
  isNegated: boolean,
): boolean {
  if (key === pinFieldOf(check, model)) {
    return !isNegated && isPinnedFilterTo(value, check.organizationId);
  }
  const field = fieldsOf(check, model).find(({ name }) => name === key);
  if (field === undefined) {
    return isFilterWithin(
      check,
      model,
      value,
      isNegated || key === NEGATION_KEY,
    );
  }
  return (
    field.kind !== "object" ||
    isFilterWithin(
      check,
      field.type,
      relationConditions(check, field, value),
      isNegated,
    )
  );
}

function isFilterWithin(
  check: ScopeCheck,
  model: string,
  filter: unknown,
  isNegated: boolean,
): boolean {
  if (Array.isArray(filter)) {
    return filter.every((part) =>
      isFilterWithin(check, model, part, isNegated),
    );
  }
  return (
    !isRecord(filter) ||
    (modelKind(check, model) !== "unknown" &&
      entriesOf(filter).every((condition) =>
        isFilterConditionWithin(check, model, condition, isNegated),
      ))
  );
}

function areConditionsWithin(
  check: ScopeCheck,
  model: string,
  where: unknown,
): boolean {
  return check.rules === "job" || isFilterWithin(check, model, where, false);
}

function isWhereWithin(
  check: ScopeCheck,
  model: string,
  where: unknown,
): boolean {
  const pinField = pinFieldOf(check, model);
  return (
    (pinField === undefined ||
      isWherePinnedTo(where, check.organizationId, pinField)) &&
    areConditionsWithin(check, model, where)
  );
}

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

function isDetachWithin(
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

function isFieldWriteWithin(
  check: ScopeCheck,
  model: string,
  key: string,
  value: unknown,
  isNewRow: boolean,
): boolean {
  const relation = relationFieldOf(check, model, key);
  if (relation !== undefined) {
    return (
      isDetachWithin(check, model, relation, value, isNewRow) &&
      isRelationWriteWithin(check, relation.type, value)
    );
  }
  if (key === pinFieldOf(check, model)) {
    return isOrganizationValueWithin(value, check.organizationId);
  }
  return true;
}

function isDataWithin(
  check: ScopeCheck,
  model: string,
  data: unknown,
  isNewRow = false,
): boolean {
  return entriesOf(data).every(([key, value]) =>
    isFieldWriteWithin(check, model, key, value, isNewRow),
  );
}

function isCreatedRowWithin(
  check: ScopeCheck,
  model: string,
  row: unknown,
): boolean {
  const pinField = pinFieldOf(check, model);
  return (
    (pinField === undefined ||
      readField(row, pinField) === check.organizationId) &&
    isDataWithin(check, model, row, true)
  );
}

function isWhereDataWithin(
  check: ScopeCheck,
  model: string,
  payload: unknown,
): boolean {
  return (
    isWhereWithin(check, model, readField(payload, "where")) &&
    isDataWithin(check, model, readField(payload, "data"))
  );
}

// WHY: a to-one nested update takes either { where?, data } or the data itself; checking both
// shapes leaves no unchecked field, and the keys "where"/"data" are not fields of a model.
function isNestedUpdateWithin(
  check: ScopeCheck,
  model: string,
  payload: unknown,
): boolean {
  return (
    isWhereDataWithin(check, model, payload) &&
    isDataWithin(check, model, payload)
  );
}

function isConnectOrCreateWithin(
  check: ScopeCheck,
  model: string,
  payload: unknown,
): boolean {
  return (
    isWhereWithin(check, model, readField(payload, "where")) &&
    isCreatedRowWithin(check, model, readField(payload, "create"))
  );
}

function isUpsertWithin(
  check: ScopeCheck,
  model: string,
  payload: unknown,
): boolean {
  return (
    isConnectOrCreateWithin(check, model, payload) &&
    isDataWithin(check, model, readField(payload, "update"))
  );
}

function isCreateManyWithin(
  check: ScopeCheck,
  model: string,
  data: unknown,
): boolean {
  return listOf(data).every((row) => isCreatedRowWithin(check, model, row));
}

type NestedEntryCheck = (
  check: ScopeCheck,
  model: string,
  entry: unknown,
) => boolean;

const NESTED_OPERATION_CHECKS = new Map<string, NestedEntryCheck>([
  ["create", isCreatedRowWithin],
  [
    "createMany",
    (check, model, entry) =>
      isCreateManyWithin(check, model, readField(entry, "data")),
  ],
  ["connect", isWhereWithin],
  ["set", isWhereWithin],
  ["disconnect", isWhereWithin],
  ["delete", isWhereWithin],
  ["deleteMany", isWhereWithin],
  ["update", isNestedUpdateWithin],
  ["updateMany", isWhereDataWithin],
  ["upsert", isUpsertWithin],
  ["connectOrCreate", isConnectOrCreateWithin],
]);

function isNestedOperationWithin(
  check: ScopeCheck,
  model: string,
  operation: string,
  payload: unknown,
): boolean {
  const checkEntry = NESTED_OPERATION_CHECKS.get(operation);
  return (
    checkEntry !== undefined &&
    listOf(payload).every((entry) => checkEntry(check, model, entry))
  );
}

function isRelationWriteWithin(
  check: ScopeCheck,
  target: string,
  value: unknown,
): boolean {
  const kind = modelKind(check, target);
  if (kind === "organization") {
    return (
      isOrganizationRelationWithin(value, check.organizationId) &&
      areConditionsWithin(check, target, readField(value, "connect"))
    );
  }
  if (kind === "identity") {
    return (
      isRecord(value) &&
      Object.keys(value).every((operation) =>
        IDENTITY_RELATION_OPERATIONS.includes(operation),
      )
    );
  }
  return (
    kind !== "unknown" &&
    isRecord(value) &&
    Object.entries(value).every(([operation, payload]) =>
      isNestedOperationWithin(check, target, operation, payload),
    )
  );
}

interface ProjectionSource {
  model: string;
  isOfScope: boolean;
}

function hasOneOrganizationRelation(check: ScopeCheck, model: string): boolean {
  return (
    fieldsOf(check, model).filter(({ type }) => type === ORGANIZATION_MODEL)
      .length < 2
  );
}

function isListOfOwnOrganization(
  check: ScopeCheck,
  source: ProjectionSource,
  relation: ScopeField,
): boolean {
  return (
    source.isOfScope &&
    modelKind(check, source.model) === "organization" &&
    relation.opposite?.holdsOrganizationKey === true &&
    (check.rules === "job" || hasOneOrganizationRelation(check, relation.type))
  );
}

// WHY: every row with an organizationId that a job reads is the job's own, so that key leads back
// to the job's organization. A request can reach a row of another one through a to-one relation.
function projectionSourceBelow(
  check: ScopeCheck,
  relation: ScopeField,
): ProjectionSource {
  return {
    model: relation.type,
    isOfScope: check.rules === "job" && relation.holdsOrganizationKey === true,
  };
}

function isTrustedToOneRelation(
  check: ScopeCheck,
  source: string,
  relation: ScopeField,
): boolean {
  return (
    check.rules === "request" &&
    relation.isList === false &&
    modelKind(check, source) === "tenant"
  );
}

function isRelationReachable(
  check: ScopeCheck,
  source: ProjectionSource,
  relation: ScopeField,
  where: unknown,
): boolean {
  const kind = modelKind(check, relation.type);
  if (kind === "organization") {
    return (
      modelKind(check, source.model) === "tenant" &&
      (relation.isList === false ||
        isWherePinnedTo(where, check.organizationId, ORGANIZATION_ID_FIELD))
    );
  }
  if (kind === "tenant") {
    return (
      isListOfOwnOrganization(check, source, relation) ||
      isTrustedToOneRelation(check, source.model, relation) ||
      isWherePinnedTo(where, check.organizationId, ORGANIZATION_FIELD)
    );
  }
  return kind !== "unknown";
}

function countSelection(
  check: ScopeCheck,
  model: string,
  value: unknown,
): unknown {
  if (value !== true) {
    return readField(value, "select");
  }
  return Object.fromEntries(
    fieldsOf(check, model).map((field) => [field.name, true]),
  );
}

function isSelectedFieldWithin(
  check: ScopeCheck,
  source: ProjectionSource,
  key: string,
  value: unknown,
): boolean {
  if (key === COUNT_KEY) {
    return isSelectionWithin(
      check,
      source,
      countSelection(check, source.model, value),
    );
  }
  const relation = relationFieldOf(check, source.model, key);
  if (relation === undefined || !value) {
    return true;
  }
  const where = readField(value, "where");
  return (
    isRelationReachable(check, source, relation, where) &&
    areConditionsWithin(check, relation.type, where) &&
    isProjectionWithin(check, projectionSourceBelow(check, relation), value)
  );
}

function isSelectionWithin(
  check: ScopeCheck,
  source: ProjectionSource,
  selection: unknown,
): boolean {
  return entriesOf(selection).every(([key, value]) =>
    isSelectedFieldWithin(check, source, key, value),
  );
}

function isProjectionWithin(
  check: ScopeCheck,
  source: ProjectionSource,
  args: unknown,
): boolean {
  return (
    isSelectionWithin(check, source, readField(args, "include")) &&
    isSelectionWithin(check, source, readField(args, "select"))
  );
}

function isOperationWithin(
  check: ScopeCheck,
  model: string,
  operation: string,
  args: Record<string, unknown>,
): boolean {
  if (READ_OPERATIONS.includes(operation)) {
    return isWhereWithin(check, model, args.where);
  }
  if (modelKind(check, model) === "identity") {
    return false;
  }
  if (WHERE_WRITE_OPERATIONS.includes(operation)) {
    return isWhereDataWithin(check, model, args);
  }
  if (operation === "create") {
    return isCreatedRowWithin(check, model, args.data);
  }
  if (CREATE_MANY_OPERATIONS.includes(operation)) {
    return isCreateManyWithin(check, model, args.data);
  }
  if (operation === "upsert") {
    return isUpsertWithin(check, model, args);
  }
  return false;
}

export function isModelQueryWithinOrganization(
  dataModel: ScopeDataModel,
  model: string,
  operation: string,
  args: unknown,
  organizationId: string,
  rules: ScopeRules = "job",
): boolean {
  const check: ScopeCheck = { dataModel, organizationId, rules };
  if (modelKind(check, model) === "unknown" || !isRecord(args)) {
    return false;
  }
  return (
    isOperationWithin(check, model, operation, args) &&
    isProjectionWithin(check, { model, isOfScope: true }, args)
  );
}
