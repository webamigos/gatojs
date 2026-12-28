import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ARCHIVE_COLUMNS,
  ORGANIZATION_COLUMN,
} from "./templates/prisma-model.js";

export type PrismaField = { name: string; type: string; attributes: string };

export type PrismaModelBlock = {
  name: string;
  file: string;
  fields: PrismaField[];
  table?: string;
};

const SCHEMA_DIR = "prisma/schema";
const MODEL_START = /^model\s+(\w+)\s*\{$/;
const RELATIONS_START = "// gato:relations:start";
const RELATIONS_END = "// gato:relations:end";
const TABLE_MAP_START = "@@map(";
const FIXED_COLUMNS = ["id", "organizationId", "createdAt", "updatedAt"];

function parseField(line: string): PrismaField {
  const [name, type, ...attributes] = line.split(/\s+/);
  return { name, type, attributes: attributes.join(" ") };
}

function isFieldLine(line: string): boolean {
  return line !== "" && !line.startsWith("//") && !line.startsWith("@@");
}

function parsePrismaModels(content: string, file: string): PrismaModelBlock[] {
  const blocks: PrismaModelBlock[] = [];
  let current: PrismaModelBlock | null = null;
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    const start = MODEL_START.exec(line);
    if (current === null) {
      if (start !== null) {
        current = { name: start[1], file, fields: [] };
      }
    } else if (line === "}") {
      blocks.push(current);
      current = null;
    } else if (line.startsWith(TABLE_MAP_START)) {
      current.table = line.split('"')[1];
    } else if (isFieldLine(line)) {
      current.fields.push(parseField(line));
    }
  }
  return blocks;
}

async function schemaFiles(projectDir: string): Promise<string[]> {
  const directory = join(projectDir, SCHEMA_DIR);
  if (!existsSync(directory)) {
    return [];
  }
  const entries = await readdir(directory);
  return entries.filter((entry) => entry.endsWith(".prisma"));
}

function withoutRelationsRegion(content: string): string {
  const start = content.indexOf(RELATIONS_START);
  const end = content.indexOf(RELATIONS_END);
  // WHY: without the region both indexes are -1 and the two slices rebuild the whole content.
  return content.slice(0, start) + content.slice(end);
}

async function readModels(
  projectDir: string,
  contentOf: (content: string) => string,
): Promise<PrismaModelBlock[]> {
  const models: PrismaModelBlock[] = [];
  for (const entry of await schemaFiles(projectDir)) {
    const file = `${SCHEMA_DIR}/${entry}`;
    const content = await readFile(join(projectDir, file), "utf8");
    models.push(...parsePrismaModels(contentOf(content), file));
  }
  return models;
}

export function readPrismaModels(
  projectDir: string,
): Promise<PrismaModelBlock[]> {
  return readModels(projectDir, (content) => content);
}

export function readHandWrittenPrismaModels(
  projectDir: string,
): Promise<PrismaModelBlock[]> {
  return readModels(projectDir, withoutRelationsRegion);
}

export function requiredColumns(
  block: PrismaModelBlock,
  knownModels: readonly string[],
): string[] {
  return block.fields
    .filter(
      ({ name, type, attributes }) =>
        !FIXED_COLUMNS.includes(name) &&
        !type.endsWith("?") &&
        !type.endsWith("[]") &&
        !attributes.includes("@default") &&
        !attributes.includes("@updatedAt") &&
        !knownModels.includes(type),
    )
    .map(({ name }) => name);
}

function columnType(block: PrismaModelBlock, column: string): string | null {
  return block.fields.find(({ name }) => name === column)?.type ?? null;
}

export function hasArchiveFilter(block: PrismaModelBlock): boolean {
  return (
    columnType(block, "archivedAt") === "DateTime?" &&
    columnType(block, "archivedById") !== null
  );
}

// WHY: the filter works with any archivedById, but defineArchive takes only these exact types.
export function missingArchiveColumns(block: PrismaModelBlock): string[] {
  return [ORGANIZATION_COLUMN, ...ARCHIVE_COLUMNS]
    .filter(([name, type]) => columnType(block, name) !== type)
    .map((column) => column.join(" "));
}

export function hasArchiveReason(block: PrismaModelBlock): boolean {
  return columnType(block, "archiveReason") === "String?";
}

export declare function addStatusFields(
  source: string,
  model: string,
): { next: string } | { problem: string };
