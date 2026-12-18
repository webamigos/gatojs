import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { modelNameProblem } from "../names.js";
import { ScaffoldRefusal } from "../project.js";
import { type PrismaModelBlock, readPrismaModels } from "../prisma-models.js";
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

export function isolationTestHint(feature: string, subject: string): TestHint {
  return {
    kind: "isolation",
    path: `src/features/${feature}/services/__tests__/${feature}-isolation.integration.test.ts`,
    subjects: [subject],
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
