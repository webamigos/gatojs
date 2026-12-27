import { readField } from "@/shared/lib/tenant-scope/organization-scope-model";
import type { ScopeField } from "@/shared/lib/tenant-scope/tenant-scope";
import { findSilentRelations, mentionsArchivedAt } from "./archive-conditions";
import { ArchiveFilterError } from "./archive-filter-error";
import type { ArchiveModels } from "./archive-models";
import { withActiveOnly, withFilledConditions } from "./archive-projection";
import { rewriteEach, rewriteEntries } from "./rewrite-entries";

const WRITTEN_ROW_KEYS: readonly string[] = ["data", "create", "update"];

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

// WHY: a to-one nested update takes either { where?, data } or the data itself; filling both
// shapes leaves no gap, and the keys "where"/"data" are not relations of a model.
function fillNestedUpdate(
  models: ArchiveModels,
  { model, hidesArchived }: ArchiveTarget,
  entry: unknown,
): unknown {
  const withWhere = hidesArchived ? withActiveOnly : withFilledConditions;
  const row = fillRow(models, model, entry);
  return rewriteEntries(withWhere(models, model, row), (key, value) =>
    key === "data" ? fillRow(models, model, value) : value,
  );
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
