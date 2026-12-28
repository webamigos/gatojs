import { moduleManifestSchema, type GatoState } from "../manifest/schema.js";

const INITIAL_VERSION = "0.1.0";

type SchemaRelation = { model: string; field: string };

export function addProjectModule(
  state: GatoState,
  entry: { name: string; description: string; files: string[] },
): GatoState {
  const manifest = moduleManifestSchema.parse({
    name: entry.name,
    version: INITIAL_VERSION,
    description: entry.description,
    files: entry.files,
  });
  return {
    ...state,
    projectModules: { ...state.projectModules, [entry.name]: { manifest } },
  };
}

function sameRelation(a: SchemaRelation, b: SchemaRelation): boolean {
  return a.model === b.model && a.field === b.field;
}

function union(known: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...known, ...added])];
}

export function addManifestEntries(
  state: GatoState,
  feature: string,
  add: {
    files?: string[];
    schemaRelations?: SchemaRelation[];
    requires?: string[];
  },
): GatoState {
  const entry = state.projectModules[feature];
  if (entry === undefined) {
    throw new Error(`Feature ${feature} is not in projectModules`);
  }
  const files = union(entry.manifest.files, add.files ?? []);
  const requires = union(entry.manifest.requires, add.requires ?? []);
  const schemaRelations = [...entry.manifest.schemaRelations];
  for (const relation of add.schemaRelations ?? []) {
    if (!schemaRelations.some((known) => sameRelation(known, relation))) {
      schemaRelations.push(relation);
    }
  }
  return {
    ...state,
    projectModules: {
      ...state.projectModules,
      [feature]: {
        manifest: { ...entry.manifest, requires, files, schemaRelations },
      },
    },
  };
}
