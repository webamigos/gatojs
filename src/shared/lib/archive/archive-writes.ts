import {
  entriesOf,
  readField,
} from "@/shared/lib/tenant-scope/organization-scope-model";
import type { ScopeField } from "@/shared/lib/tenant-scope/tenant-scope";
import { findSilentRelations, mentionsArchivedAt } from "./archive-conditions";
import { ArchiveFilterError } from "./archive-filter-error";
import type { ArchiveModels } from "./archive-models";
import { withActiveOnly, withFilledConditions } from "./archive-projection";
import { isPlainRecord, rewriteEach, rewriteEntries } from "./rewrite-entries";

const WRITTEN_ROW_KEYS: readonly string[] = ["data", "create", "update"];
const UPDATE_WRAPPER_KEYS: readonly string[] = ["where", "data"];

export interface ArchiveTarget {
  model: string;
  operation: string;
  hidesArchived: boolean;
}

export function assertDeleteSpeaks(
  models: ArchiveModels,
  { model, operation, hidesArchived }: ArchiveTarget,
  where: unknown,
): void {
  if (hidesArchived && !mentionsArchivedAt(where)) {
    throw new ArchiveFilterError(model, operation);
  }
  const [silentRelation] = findSilentRelations(models, model, where);
  if (silentRelation !== undefined) {
    throw new ArchiveFilterError(model, operation, silentRelation);
  }
}

export function withSpokenWhere(
  models: ArchiveModels,
  { model, operation, hidesArchived }: ArchiveTarget,
  args: unknown,
): unknown {
  if (hidesArchived && !mentionsArchivedAt(readField(args, "where"))) {
    throw new ArchiveFilterError(model, operation);
  }
  return withFilledConditions(models, model, args);
}

export function fillWrittenRows(
  models: ArchiveModels,
  model: string,
  args: unknown,
): unknown {
  return rewriteEntries(args, (key, value) =>
    WRITTEN_ROW_KEYS.includes(key) ? fillRow(models, model, value) : value,
  );
}

function fillRow(models: ArchiveModels, model: string, row: unknown): unknown {
  return rewriteEntries(row, (key, value) => {
    const relation = models.relationToArchivable(model, key);
    return relation === undefined
      ? value
      : fillRelationWrite(models, relation, value);
  });
}

function fillRelationWrite(
  models: ArchiveModels,
  relation: ScopeField,
  write: unknown,
): unknown {
  return rewriteEntries(write, (operation, payload) => {
    const fillEntry = NESTED_WRITES.get(operation);
    if (fillEntry === undefined || payload === undefined) {
      return payload;
    }
    const target: ArchiveTarget = {
      model: relation.type,
      operation,
      hidesArchived: models.isArchivableList(relation),
    };
    return rewriteEach(payload, (entry) => fillEntry(models, target, entry));
  });
}

type NestedWrite = (
  models: ArchiveModels,
  target: ArchiveTarget,
  entry: unknown,
) => unknown;

function fillNestedCreate(
  models: ArchiveModels,
  { model }: ArchiveTarget,
  row: unknown,
): unknown {
  return fillRow(models, model, row);
}

// WHY: Prisma reads a to-one nested update as { where?, data } when nothing else stands beside
// data, also for a model with a field named data; otherwise the entry is the written row itself.
// An entry of a list is always { where, data }.
function isUpdateWrapper(entry: unknown): boolean {
  return (
    isPlainRecord(readField(entry, "data")) &&
    entriesOf(entry).every(
      ([key, value]) =>
        value === undefined || UPDATE_WRAPPER_KEYS.includes(key),
    )
  );
}

function fillNestedUpdate(
  models: ArchiveModels,
  { model, hidesArchived }: ArchiveTarget,
  entry: unknown,
): unknown {
  if (hidesArchived) {
    return fillWrittenRows(models, model, withActiveOnly(models, model, entry));
  }
  const row = fillRow(models, model, entry);
  return isUpdateWrapper(row)
    ? fillWrittenRows(models, model, withFilledConditions(models, model, row))
    : row;
}

function fillNestedUpsert(
  models: ArchiveModels,
  target: ArchiveTarget,
  entry: unknown,
): unknown {
  return fillWrittenRows(
    models,
    target.model,
    withSpokenWhere(models, target, entry),
  );
}

function checkNestedDelete(
  models: ArchiveModels,
  target: ArchiveTarget,
  where: unknown,
): unknown {
  assertDeleteSpeaks(models, target, where);
  return where;
}

const NESTED_WRITES = new Map<string, NestedWrite>([
  ["create", fillNestedCreate],
  ["update", fillNestedUpdate],
  ["updateMany", fillNestedUpdate],
  ["upsert", fillNestedUpsert],
  ["connectOrCreate", fillNestedUpsert],
  ["delete", checkNestedDelete],
  ["deleteMany", checkNestedDelete],
]);
