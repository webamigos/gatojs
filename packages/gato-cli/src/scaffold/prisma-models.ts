import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { editKeepingLineEnds, type FileEdit } from "./source-text.js";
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

const SCALAR_TYPES = [
  "String",
  "DateTime",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "Json",
  "Bytes",
];
const STATUS_FIELDS = [
  { name: "status", type: "String", needs: '@default("draft")', more: "" },
  {
    name: "statusSince",
    type: "DateTime",
    needs: "@default(now())",
    more: ' @map("status_since") @db.Timestamptz',
  },
] as const;
const STATUS_INDEX = "  @@index([organizationId, status, statusSince])";
const STATUS_INDEX_LINE =
  /^@@index\(\[organizationId,\s*status,\s*statusSince\]/;
const FIELD_COLUMNS = /^\s+(\S+\s+)(\S+\s+)/;

type ModelLine = { index: number; text: string };

function modelLines(
  lines: readonly string[],
  model: string,
): ModelLine[] | null {
  const start = lines.findIndex(
    (line) => MODEL_START.exec(line.trim())?.[1] === model,
  );
  const end = lines.findIndex(
    (line, index) => index > start && line.trim() === "}",
  );
  return start === -1 || end === -1
    ? null
    : lines
        .slice(start, end + 1)
        .map((line, offset) => ({ index: start + offset, text: line.trim() }));
}

function fieldLine(
  columns: readonly string[],
  { name, type, needs, more }: (typeof STATUS_FIELDS)[number],
): string {
  const [nameWidth, typeWidth] = columns.map(({ length }) => length);
  return `  ${`${name} `.padEnd(nameWidth)}${`${type} `.padEnd(typeWidth)}${needs}${more}`;
}

function lastIndex(lines: readonly ModelLine[]): number | undefined {
  return lines.at(-1)?.index;
}

export function addStatusFields(source: string, model: string): FileEdit {
  return editKeepingLineEnds(source, (unixSource) =>
    withStatusFields(unixSource, model),
  );
}

function withStatusFields(source: string, model: string): FileEdit {
  const lines = source.split("\n");
  const block = modelLines(lines, model);
  if (block === null) {
    return { problem: `Cannot read model ${model}` };
  }
  const fields = block
    .slice(1, -1)
    .filter(({ text }) => isFieldLine(text))
    .map((line) => ({
      ...line,
      ...parseField(line.text.replace(/\s\/\/.*$/, "")),
    }));
  const unusable = STATUS_FIELDS.filter((wanted) =>
    fields.some(
      ({ name, type, attributes }) =>
        name === wanted.name &&
        (type !== wanted.type || !attributes.includes(wanted.needs)),
    ),
  );
  if (unusable.length > 0) {
    const needed = unusable
      .map(({ name, type, needs }) => `${name} ${type} ${needs}`)
      .join(" and ");
    return {
      problem: `Model ${model} already has a field the workflow cannot use; it needs ${needed}. Change the field, or write the workflow by hand`,
    };
  }
  const columns =
    FIELD_COLUMNS.exec(
      lines[fields.find(({ name }) => name === "organizationId")?.index ?? -1],
    )?.slice(1) ?? [];
  const missing = STATUS_FIELDS.filter(
    (wanted) => !fields.some(({ name }) => name === wanted.name),
  ).map((wanted) => fieldLine(columns, wanted));
  const scalars = fields.filter(({ type }) =>
    SCALAR_TYPES.includes(type.replace(/\?$/, "")),
  );
  const attributes = block.filter(({ text }) => text.startsWith("@@"));
  const indexes = attributes.filter(({ text }) => text.startsWith("@@index"));
  const [first] = block;
  const last = block[block.length - 1];
  const afterFields = lastIndex(scalars) ?? first.index;
  const beforeAttributes = (attributes[0] ?? last).index - 1;
  const afterIndexes = lastIndex(indexes) ?? beforeAttributes;
  const index = indexes.some(({ text }) => STATUS_INDEX_LINE.test(text))
    ? []
    : [...(attributes.length === 0 ? [""] : []), STATUS_INDEX];
  return {
    next: lines
      .flatMap((line, position) => [
        line,
        ...(position === afterFields ? missing : []),
        ...(position === afterIndexes ? index : []),
      ])
      .join("\n"),
  };
}
