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

function isNullableArchiveDate(field: ScopeField): boolean {
  return (
    field.name === ARCHIVED_AT_FIELD &&
    field.type === "DateTime" &&
    field.isOptional === true
  );
}

function findArchivableModels(dataModel: ScopeDataModel): string[] {
  const scalarNamesByModel = Object.fromEntries(
    Object.entries(dataModel)
      .filter(([, { fields }]) => fields.some(isNullableArchiveDate))
      .map(([model, { fields }]) => [
        model,
        fields.filter(({ kind }) => kind !== "object").map(({ name }) => name),
      ]),
  );
  return findTenantScopedModels(scalarNamesByModel).filter((model) =>
    scalarNamesByModel[model].includes(ARCHIVED_BY_FIELD),
  );
}

function withModelsLeadingTo(
  dataModel: ScopeDataModel,
  targets: ReadonlySet<string>,
): ReadonlySet<string> {
  const found = Object.entries(dataModel)
    .filter(
      ([model, { fields }]) =>
        targets.has(model) || fields.some(({ type }) => targets.has(type)),
    )
    .map(([model]) => model);
  return found.length === targets.size
    ? targets
    : withModelsLeadingTo(dataModel, new Set(found));
}

export function describeArchiveModels(
  dataModel: ScopeDataModel,
): ArchiveModels {
  const archivable = new Set(findArchivableModels(dataModel));
  const leading = withModelsLeadingTo(dataModel, archivable);

  return {
    isArchivable: (model) => archivable.has(model),
    isArchivableList: ({ isList, type }) =>
      isList === true && archivable.has(type),
    leadsToArchivable: (model) => leading.has(model),
    relationToArchivable: (model, key) =>
      dataModel[model].fields.find(
        ({ name, type }) => name === key && leading.has(type),
      ),
    listRelations: (model) =>
      dataModel[model].fields.filter(({ isList }) => isList === true),
  };
}
