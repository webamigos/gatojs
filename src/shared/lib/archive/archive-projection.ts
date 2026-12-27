import {
  isRecord,
  readField,
} from "@/shared/lib/tenant-scope/organization-scope-model";
import type { ScopeField } from "@/shared/lib/tenant-scope/tenant-scope";
import { fillActiveOnly, fillRelationConditions } from "./archive-conditions";
import type { ArchiveModels } from "./archive-models";
import { rewriteEntries } from "./rewrite-entries";

const PROJECTION_KEYS: readonly string[] = ["include", "select"];
const COUNT_KEY = "_count";

export function withActiveOnly(
  models: ArchiveModels,
  model: string,
  args: unknown,
): unknown {
  return isRecord(args)
    ? { ...args, where: fillActiveOnly(models, model, args.where) }
    : args;
}

export function withFilledConditions(
  models: ArchiveModels,
  model: string,
  args: unknown,
): unknown {
  return rewriteEntries(args, (key, value) =>
    key === "where" ? fillRelationConditions(models, model, value) : value,
  );
}

export function fillProjection(
  models: ArchiveModels,
  model: string,
  args: unknown,
): unknown {
  return rewriteEntries(args, (key, value) =>
    PROJECTION_KEYS.includes(key) ? fillSelection(models, model, value) : value,
  );
}

function fillSelection(
  models: ArchiveModels,
  model: string,
  selection: unknown,
): unknown {
  return rewriteEntries(selection, (key, value) => {
    if (key === COUNT_KEY) {
      return fillCount(models, model, value);
    }
    const relation = models.relationToArchivable(model, key);
    return relation === undefined
      ? value
      : fillSelectedRelation(models, relation, value);
  });
}

function fillSelectedRelation(
  models: ArchiveModels,
  relation: ScopeField,
  value: unknown,
): unknown {
  if (models.isArchivableList(relation)) {
    const args = value === true ? {} : value;
    return fillProjection(
      models,
      relation.type,
      withActiveOnly(models, relation.type, args),
    );
  }
  return fillProjection(
    models,
    relation.type,
    withFilledConditions(models, relation.type, value),
  );
}

function fillCount(
  models: ArchiveModels,
  model: string,
  value: unknown,
): unknown {
  const selection = readField(value, "select");
  if (isRecord(value) && isRecord(selection)) {
    return { ...value, select: fillSelection(models, model, selection) };
  }
  const lists = models.listRelations(model);
  if (value !== true || !lists.some(models.isArchivableList)) {
    return value;
  }
  const everyList = Object.fromEntries(lists.map(({ name }) => [name, true]));
  return { select: fillSelection(models, model, everyList) };
}
