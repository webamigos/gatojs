import { globToRegExp } from "./glob";
import { existingFiles, readRepoFile } from "./repo-files";

export interface SchemaFile {
  path: string;
  text: string;
}

export interface ModuleFiles {
  name: string;
  files: readonly string[];
}

interface Field {
  name: string;
  type: string;
  isRequired: boolean;
  attributes: string;
}

interface Model {
  name: string;
  path: string;
  module: string | undefined;
  fields: Field[];
}

interface StateModule {
  manifest?: { files?: string[] };
}

const STATE_FILE = ".gato/state.json";
const MODEL_BLOCK = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
const FIELD_LINE = /^(\w+)\s+(\w+)(\?|\[\])?\s*(.*)$/;
const TRAILING_COMMENT = /\s\/\/.*$/;
const RELATION_COLUMNS = /@relation\([^)]*fields:\s*\[([^\]]*)\]/;
const ON_DELETE = /onDelete:\s*(\w+)/;

export function readModuleFiles(root: string): ModuleFiles[] {
  if (existingFiles(root, [STATE_FILE]).length === 0) {
    return [];
  }
  const state = JSON.parse(readRepoFile(root, STATE_FILE)) as {
    modules?: Record<string, StateModule>;
    projectModules?: Record<string, StateModule>;
  };
  return Object.entries({ ...state.modules, ...state.projectModules }).map(
    ([name, entry]) => ({ name, files: entry.manifest?.files ?? [] }),
  );
}

function parseFields(body: string): Field[] {
  return body.split("\n").flatMap((raw) => {
    const match = FIELD_LINE.exec(raw.trim().replace(TRAILING_COMMENT, ""));
    return match === null
      ? []
      : [
          {
            name: match[1] as string,
            type: match[2] as string,
            isRequired: match[3] === undefined,
            attributes: match[4] as string,
          },
        ];
  });
}

function parseModels(
  files: readonly SchemaFile[],
  modules: readonly ModuleFiles[],
): Model[] {
  return files.flatMap(({ path, text }) => {
    const owner = modules.find((module) =>
      module.files.some((glob) => globToRegExp(glob).test(path)),
    )?.name;
    return [...text.matchAll(MODEL_BLOCK)].map((match) => ({
      name: match[1] as string,
      path,
      module: owner,
      fields: parseFields(match[2] as string),
    }));
  });
}

function relationColumns(field: Field): string | undefined {
  return RELATION_COLUMNS.exec(field.attributes)?.[1]?.trim();
}

// WHY: Prisma takes Restrict for a required relation that names no onDelete, and SetNull for an optional one.
function deleteAction(field: Field): string {
  return (
    ON_DELETE.exec(field.attributes)?.[1] ??
    (field.isRequired ? "Restrict" : "SetNull")
  );
}

function goesWithItsOrganization(model: Model): boolean {
  return model.fields.some(
    (field) =>
      field.type === "Organization" &&
      relationColumns(field) === "organizationId" &&
      deleteAction(field) === "Cascade",
  );
}

export function findRestrictsBetweenModules(
  files: readonly SchemaFile[],
  modules: readonly ModuleFiles[],
): string[] {
  const models = parseModels(files, modules);
  const byName = new Map(models.map((model) => [model.name, model]));
  return models
    .filter((model) => !goesWithItsOrganization(model))
    .flatMap((model) =>
      model.fields.flatMap((field) => {
        const target = byName.get(field.type);
        return target === undefined ||
          target.module === model.module ||
          deleteAction(field) !== "Restrict"
          ? []
          : [
              `${model.path}: ${model.name}.${field.name} restricts the deletion of ${target.name} of another module, but ${model.name} has no organizationId of its own with onDelete: Cascade`,
            ];
      }),
    );
}
