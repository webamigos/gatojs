import {
  entriesOf,
  listOf,
  readField,
} from "@/shared/lib/tenant-scope/organization-scope-model";
import type { ScopeField } from "@/shared/lib/tenant-scope/tenant-scope";
import { ARCHIVED_AT_FIELD, type ArchiveModels } from "./archive-models";
import { archivedOnly } from "./archive-state";
import { isPlainRecord, rewriteEach, rewriteEntries } from "./rewrite-entries";

const COMBINATORS: readonly string[] = ["AND", "OR", "NOT"];
const SINGLE_RELATION_OPERATORS: readonly string[] = ["is", "isNot"];
const EVERY_OPERATOR = "every";

const ACTIVE = { [ARCHIVED_AT_FIELD]: null };
const ARCHIVED = { [ARCHIVED_AT_FIELD]: archivedOnly };

function hasDefinedOperator(filter: Record<string, unknown>): boolean {
  return Object.values(filter).some((operand) =>
    isPlainRecord(operand)
      ? hasDefinedOperator(operand)
      : operand !== undefined,
  );
}

// WHY: Prisma drops an undefined operator, so a filter of only those says nothing about archived
// rows; the literal {} is anyArchiveState.
function saysArchiveState(filter: unknown): boolean {
  if (!isPlainRecord(filter)) {
    return filter !== undefined;
  }
  return Object.keys(filter).length === 0 || hasDefinedOperator(filter);
}

export function mentionsArchivedAt(where: unknown): boolean {
  return entriesOf(where).some(([key, value]) =>
    key === ARCHIVED_AT_FIELD
      ? saysArchiveState(value)
      : COMBINATORS.includes(key) && listOf(value).some(mentionsArchivedAt),
  );
}

export function fillRelationConditions(
  models: ArchiveModels,
  model: string,
  where: unknown,
): unknown {
  return rewriteEntries(where, (key, value) => {
    const relation = models.relationToArchivable(model, key);
    if (relation !== undefined) {
      return fillRelationCondition(models, relation, value);
    }
    return COMBINATORS.includes(key)
      ? rewriteEach(value, (part) =>
          fillRelationConditions(models, model, part),
        )
      : value;
  });
}

export function fillActiveOnly(
  models: ArchiveModels,
  model: string,
  where: unknown = {},
): unknown {
  const filled = fillRelationConditions(models, model, where);
  return !isPlainRecord(filled) || mentionsArchivedAt(where)
    ? filled
    : { ...filled, ...ACTIVE };
}

// WHY: Prisma drops an empty member of a list, so the condition stands next to ACTIVE, and it
// reads an empty OR as "nothing" only at the top, so OR alternatives get a group of their own.
function fillEvery(
  models: ArchiveModels,
  model: string,
  condition: Record<string, unknown>,
): unknown {
  const filled = fillRelationConditions(models, model, condition);
  if (!isPlainRecord(filled) || mentionsArchivedAt(condition)) {
    return filled;
  }
  const { OR: alternatives, ...rest } = filled;
  if (!Array.isArray(alternatives)) {
    return archivedOrMatching(filled);
  }
  return {
    AND: [archivedOrMatching(rest), { OR: [ARCHIVED, ...alternatives] }],
  };
}

function archivedOrMatching(condition: unknown): Record<string, unknown> {
  return { OR: [ARCHIVED, { AND: [ACTIVE, condition] }] };
}

function fillRelationCondition(
  models: ArchiveModels,
  relation: ScopeField,
  condition: unknown,
): unknown {
  return relation.isList === true
    ? rewriteEntries(condition, (operator, value) =>
        fillListOperator(models, relation, operator, value),
      )
    : fillSingleRelation(models, relation.type, condition);
}

function fillListOperator(
  models: ArchiveModels,
  relation: ScopeField,
  operator: string,
  condition: unknown,
): unknown {
  if (!isPlainRecord(condition)) {
    return condition;
  }
  if (!models.isArchivableList(relation)) {
    return fillRelationConditions(models, relation.type, condition);
  }
  return operator === EVERY_OPERATOR
    ? fillEvery(models, relation.type, condition)
    : fillActiveOnly(models, relation.type, condition);
}

function fillSingleRelation(
  models: ArchiveModels,
  model: string,
  condition: unknown,
): unknown {
  return rewriteEntries(
    fillRelationConditions(models, model, condition),
    (key, value) =>
      SINGLE_RELATION_OPERATORS.includes(key)
        ? fillRelationConditions(models, model, value)
        : value,
  );
}

export function findSilentRelations(
  models: ArchiveModels,
  model: string,
  where: unknown,
): string[] {
  return entriesOf(where).flatMap(([key, value]) => {
    const relation = models.relationToArchivable(model, key);
    if (relation !== undefined) {
      return findSilentInRelation(models, relation, value);
    }
    return COMBINATORS.includes(key)
      ? listOf(value).flatMap((part) =>
          findSilentRelations(models, model, part),
        )
      : [];
  });
}

function findSilentInRelation(
  models: ArchiveModels,
  relation: ScopeField,
  condition: unknown,
): string[] {
  if (relation.isList !== true) {
    return [
      condition,
      ...SINGLE_RELATION_OPERATORS.map((key) => readField(condition, key)),
    ].flatMap((part) => findSilentRelations(models, relation.type, part));
  }
  return entriesOf(condition)
    .filter(([, value]) => value !== undefined)
    .flatMap(([, value]) =>
      models.isArchivableList(relation) && !mentionsArchivedAt(value)
        ? [relation.name]
        : findSilentRelations(models, relation.type, value),
    );
}
