import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { compareCodePoint } from "../compare.js";
import type { ModuleManifest } from "../manifest/schema.js";
import { globToRegExp } from "../source/files.js";
import { hasRegion, replaceRegion } from "./regions.js";

export type RegionWrite = { file: string; current: string; next: string };

type ModelBlock = { file: string; text: string };

const SCHEMA_DIR = "prisma/schema";
const MARKER = "relations";
const CORE_MODELS = ["User", "Organization"];
const CORE_FILES = [
  `${SCHEMA_DIR}/auth.prisma`,
  `${SCHEMA_DIR}/organizations.prisma`,
];
const MODEL_BLOCK = /^[ \t]*model[ \t]+(\w+)[ \t]*\{[\s\S]*?^[ \t]*\}/gm;

export async function schemaFiles(projectDir: string): Promise<string[]> {
  const names = await readdir(join(projectDir, SCHEMA_DIR)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    },
  );
  return names
    .filter((name) => name.endsWith(".prisma"))
    .sort(compareCodePoint)
    .map((name) => `${SCHEMA_DIR}/${name}`);
}

async function readSchemas(projectDir: string): Promise<Map<string, string>> {
  const schemas = new Map<string, string>();
  for (const file of await schemaFiles(projectDir)) {
    schemas.set(file, await readFile(join(projectDir, file), "utf8"));
  }
  return schemas;
}

function modelBlocks(
  schemas: ReadonlyMap<string, string>,
): Map<string, ModelBlock> {
  const blocks = new Map<string, ModelBlock>();
  for (const [file, content] of schemas) {
    for (const [text, model] of content.matchAll(MODEL_BLOCK)) {
      blocks.set(model, { file, text });
    }
  }
  return blocks;
}

function assertTarget(
  module: ModuleManifest,
  model: string,
  block: ModelBlock | undefined,
  modules: readonly ModuleManifest[],
): void {
  const start = `Module ${module.name} adds a relation to the model ${model}`;
  if (block === undefined) {
    throw new Error(`${start}, but no installed module has it`);
  }
  const { file, text } = block;
  const owner = modules.find(({ files }) =>
    files.some((glob) => globToRegExp(glob).test(file)),
  );
  if (
    owner !== undefined &&
    owner.name !== "core" &&
    owner.name !== module.name &&
    !module.requires.includes(owner.name)
  ) {
    throw new Error(
      `${start} of the module ${owner.name}, but does not name ${owner.name} in requires`,
    );
  }
  if (!hasRegion(text, MARKER)) {
    throw new Error(
      `${file}: the model ${model} has no region for relations of other modules; add these two lines inside it:\n  // gato:relations:start\n  // gato:relations:end`,
    );
  }
}

function linesByModel(
  modules: readonly ModuleManifest[],
  blocks: ReadonlyMap<string, ModelBlock>,
): Map<string, string[]> {
  const lines = new Map<string, string[]>();
  for (const module of modules) {
    for (const { model, field } of module.schemaRelations) {
      if (CORE_MODELS.includes(model)) {
        continue;
      }
      assertTarget(module, model, blocks.get(model), modules);
      lines.set(model, [...(lines.get(model) ?? []), `  ${field}`]);
    }
  }
  return lines;
}

export async function moduleRelationWrites(
  projectDir: string,
  modules: readonly ModuleManifest[],
): Promise<RegionWrite[]> {
  const schemas = await readSchemas(projectDir);
  const lines = linesByModel(modules, modelBlocks(schemas));
  return [...schemas]
    .filter(([file]) => !CORE_FILES.includes(file))
    .map(([file, current]) => ({
      file,
      current,
      next: current.replace(MODEL_BLOCK, (text: string, model: string) =>
        hasRegion(text, MARKER)
          ? replaceRegion(
              text,
              file,
              MARKER,
              (lines.get(model) ?? []).join("\n"),
            )
          : text,
      ),
    }));
}
