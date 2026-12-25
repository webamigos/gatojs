import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { declaredPermissions } from "../module-file.js";
import { modelNameProblem } from "../names.js";
import { ScaffoldRefusal } from "../project.js";
import { type PrismaModelBlock, readPrismaModels } from "../prisma-models.js";
import { queryExportName } from "../templates/query.js";
import type { PlannedCreate, PlannedEdit, TestHint } from "../types.js";

export type FileChanges = { creates: PlannedCreate[]; edits: PlannedEdit[] };

export type ModelBinding = {
  block: PrismaModelBlock;
  knownModels: string[];
};

export async function readOptional(
  projectDir: string,
  path: string,
): Promise<string | null> {
  const file = join(projectDir, path);
  return existsSync(file) ? readFile(file, "utf8") : null;
}

export async function readOptionalJson(
  projectDir: string,
  path: string,
): Promise<string | null> {
  const content = await readOptional(projectDir, path);
  try {
    JSON.parse(content ?? "null");
  } catch {
    throw new ScaffoldRefusal(`Cannot read ${path}: invalid JSON`);
  }
  return content;
}

export function fileChange(
  path: string,
  previous: string | null,
  next: string,
): FileChanges {
  if (previous === null) {
    return { creates: [{ path, content: next }], edits: [] };
  }
  return {
    creates: [],
    edits: previous === next ? [] : [{ path, previous, next }],
  };
}

export function mergeChanges(changes: readonly FileChanges[]): FileChanges {
  return {
    creates: changes.flatMap(({ creates }) => creates),
    edits: changes.flatMap(({ edits }) => edits),
  };
}

export function kindProblem(
  kind: string,
  kinds: readonly string[],
): string | null {
  return kinds.includes(kind)
    ? null
    : `--kind "${kind}": use one of ${kinds.join(", ")}`;
}

export function permissionProblem(input: {
  feature: string;
  permission: string | undefined;
  moduleSource: string | null;
  modulePath: string;
  subject: "command" | "tool";
}): string | null {
  const { feature, permission, moduleSource, modulePath, subject } = input;
  if (permission === undefined) {
    return null;
  }
  if (!permission.startsWith(`${feature}.`)) {
    return `Permission "${permission}" must start with "${feature}."`;
  }
  if (moduleSource === null) {
    return `Module file not found: ${modulePath}`;
  }
  const declared = declaredPermissions(moduleSource);
  if (declared === null) {
    return `Cannot read permissions in ${modulePath}; write the ${subject}'s permission by hand`;
  }
  return declared.includes(permission)
    ? null
    : `Permission ${permission} is not declared in ${modulePath}`;
}

export type ExistingQuery = {
  path: string;
  exportName: string;
  source: string;
};

export function queryFilePath(feature: string, name: string): string {
  return `src/features/${feature}/services/queries/${name}-query.ts`;
}

export async function readQuery(
  projectDir: string,
  feature: string,
  name: string,
): Promise<ExistingQuery | { problem: string }> {
  const path = queryFilePath(feature, name);
  const source = await readOptional(projectDir, path);
  return source === null
    ? { problem: `Query ${name} not found: ${path}` }
    : { path, exportName: queryExportName(name), source };
}

export function isolationTestHint(
  feature: string,
  ...subjects: string[]
): TestHint {
  return {
    kind: "isolation",
    path: `src/features/${feature}/services/__tests__/${feature}-isolation.integration.test.ts`,
    subjects,
  };
}

export async function bindModel(
  projectDir: string,
  input: {
    feature: string;
    requested: string | undefined;
    noModelProblem: string;
  },
): Promise<ModelBinding | { problem: string }> {
  const file = `prisma/schema/${input.feature}.prisma`;
  const models = await readPrismaModels(projectDir);
  const knownModels = models.map(({ name }) => name);
  const own = models.filter((block) => block.file === file);
  if (input.requested !== undefined) {
    const block = own.find(({ name }) => name === input.requested);
    const problem =
      modelNameProblem(input.requested) ??
      `Model ${input.requested} is not in ${file}`;
    return block === undefined ? { problem } : { block, knownModels };
  }
  if (own.length === 0) {
    return { problem: input.noModelProblem };
  }
  if (own.length > 1) {
    const names = own.map(({ name }) => name).join(", ");
    return {
      problem: `Feature ${input.feature} has several models (${names}); pass --model <Name>`,
    };
  }
  return { block: own[0], knownModels };
}
