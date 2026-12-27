import { readField } from "@/shared/lib/tenant-scope/organization-scope-model";
import type { ScopeDataModel } from "@/shared/lib/tenant-scope/tenant-scope";
import { describeArchiveModels, type ArchiveModels } from "./archive-models";
import {
  fillProjection,
  withActiveOnly,
  withFilledConditions,
} from "./archive-projection";
import {
  assertDeleteSpeaks,
  fillWrittenRows,
  withSpokenWhere,
} from "./archive-writes";

const ACTIVE_ONLY_OPERATIONS: readonly string[] = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
];

const DELETE_OPERATIONS: readonly string[] = ["delete", "deleteMany"];

export interface ArchiveFilter {
  isArchivable(model: string): boolean;
  apply(model: string, operation: string, args: unknown): unknown;
}

function fillOwnWhere(
  models: ArchiveModels,
  model: string,
  operation: string,
  args: unknown,
): unknown {
  const hidesArchived = models.isArchivable(model);
  const target = { model, operation, hidesArchived };
  if (DELETE_OPERATIONS.includes(operation)) {
    assertDeleteSpeaks(models, target, readField(args, "where"));
    return args;
  }
  if (operation === "upsert") {
    return withSpokenWhere(models, target, args);
  }
  return hidesArchived && ACTIVE_ONLY_OPERATIONS.includes(operation)
    ? withActiveOnly(models, model, args ?? {})
    : withFilledConditions(models, model, args);
}

export function createArchiveFilter(dataModel: ScopeDataModel): ArchiveFilter {
  const models = describeArchiveModels(dataModel);
  return {
    isArchivable: models.isArchivable,
    apply(model, operation, args) {
      if (!models.leadsToArchivable(model)) {
        return args;
      }
      const filled = fillOwnWhere(models, model, operation, args);
      return fillProjection(
        models,
        model,
        fillWrittenRows(models, model, filled),
      );
    },
  };
}
