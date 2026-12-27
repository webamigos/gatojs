import {
  findTenantScopedModels,
  type ScopeDataModel,
  type ScopeField,
} from "@/shared/lib/tenant-scope/tenant-scope";

export const ARCHIVED_AT_FIELD = "archivedAt";
const ARCHIVED_BY_FIELD = "archivedById";

export interface ArchiveModels {
  isArchivable(model: string): boolean;
  isArchivableList(relation: ScopeField): boolean;
  leadsToArchivable(model: string): boolean;
  relationToArchivable(model: string, key: string): ScopeField | undefined;
  listRelations(model: string): readonly ScopeField[];
}

function isRelation(field: ScopeField): boolean {
  return field.kind === "object";
}

function scalarFieldNames(
  dataModel: ScopeDataModel,
): Record<string, readonly string[]> {
  return Object.fromEntries(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      fields.filter((field) => !isRelation(field)).map(({ name }) => name),
    ]),
  );
}

function isNullableArchiveDate(field: ScopeField): boolean {
  return (
    field.name === ARCHIVED_AT_FIELD &&
    field.type === "DateTime" &&
    field.isOptional === true
  );
}

function findArchivableModels(dataModel: ScopeDataModel): string[] {
  const scalarNames = scalarFieldNames(dataModel);
  return findTenantScopedModels(scalarNames).filter(
    (model) =>
      scalarNames[model]?.includes(ARCHIVED_BY_FIELD) === true &&
      dataModel[model]?.fields.some(isNullableArchiveDate) === true,
  );
}

function withModelsLeadingTo(
  dataModel: ScopeDataModel,
  targets: readonly string[],
): ReadonlySet<string> {
  const found = new Set(targets);
  let sizeBefore: number;
  do {
    sizeBefore = found.size;
    for (const [model, { fields }] of Object.entries(dataModel)) {
      if (fields.some((field) => isRelation(field) && found.has(field.type))) {
        found.add(model);
      }
    }
  } while (found.size > sizeBefore);
  return found;
}

function relationsByModel(
  dataModel: ScopeDataModel,
): ReadonlyMap<string, ReadonlyMap<string, ScopeField>> {
  return new Map(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      new Map(fields.filter(isRelation).map((field) => [field.name, field])),
    ]),
  );
}

export function describeArchiveModels(
  dataModel: ScopeDataModel,
): ArchiveModels {
  const archivableModels = findArchivableModels(dataModel);
  const archivable = new Set(archivableModels);
  const leading = withModelsLeadingTo(dataModel, archivableModels);
  const relations = relationsByModel(dataModel);

  return {
    isArchivable: (model) => archivable.has(model),
    isArchivableList: ({ isList, type }) =>
      isList === true && archivable.has(type),
    leadsToArchivable: (model) => leading.has(model),
    relationToArchivable(model, key) {
      const relation = relations.get(model)?.get(key);
      return relation && leading.has(relation.type) ? relation : undefined;
    },
    listRelations: (model) =>
      [...(relations.get(model)?.values() ?? [])].filter(
        ({ isList }) => isList === true,
      ),
  };
}
