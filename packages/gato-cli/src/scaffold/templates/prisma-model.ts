const WORD_BOUNDARY = /([a-z0-9])([A-Z])/g;
const SIBILANT_ENDING = /(s|x|z|ch|sh)$/;
const CONSONANT_Y_ENDING = /[^aeiou]y$/;

function pluralPascal(model: string): string {
  if (SIBILANT_ENDING.test(model)) {
    return `${model}es`;
  }
  if (CONSONANT_Y_ENDING.test(model)) {
    return `${model.slice(0, -1)}ies`;
  }
  return `${model}s`;
}

export function modelWords(model: string, separator: string): string {
  return model.replace(WORD_BOUNDARY, `$1${separator}$2`).toLowerCase();
}

export function modelCamel(model: string): string {
  return `${model.charAt(0).toLowerCase()}${model.slice(1)}`;
}

export function modelKebab(model: string): string {
  return modelWords(model, "-");
}

export function snakePlural(model: string): string {
  return modelWords(pluralPascal(model), "_");
}

export function relationFieldName(model: string): string {
  return modelCamel(pluralPascal(model));
}

const NAME_WIDTH = 14;

type Column = [name: string, type: string, attributes: string];

export const ORGANIZATION_COLUMN: Column = [
  "organizationId",
  "String",
  '@map("organization_id") @db.Uuid',
];

const COLUMNS: readonly Column[] = [
  ["id", "String", "@id @default(uuid(7)) @db.Uuid"],
  ORGANIZATION_COLUMN,
  [
    "createdAt",
    "DateTime",
    '@default(now()) @map("created_at") @db.Timestamptz',
  ],
  ["updatedAt", "DateTime", '@updatedAt @map("updated_at") @db.Timestamptz'],
];

export const ARCHIVE_COLUMNS: readonly Column[] = [
  ["archivedAt", "DateTime?", '@map("archived_at") @db.Timestamptz'],
  ["archivedById", "String?", '@map("archived_by_id") @db.Uuid'],
];

const ARCHIVE_REASON_COLUMN: Column = [
  "archiveReason",
  "String?",
  '@map("archive_reason")',
];

function alignedColumns(columns: readonly Column[]): string {
  const typeWidth = Math.max(...columns.map(([, type]) => type.length));
  return columns
    .map(
      ([name, type, attributes]) =>
        `  ${name.padEnd(NAME_WIDTH)} ${type.padEnd(typeWidth)} ${attributes}`,
    )
    .join("\n");
}

export function modelTemplate(input: {
  model: string;
  table: string;
  archivable?: boolean;
  archiveReason?: boolean;
}): string {
  const columns = [
    ...COLUMNS,
    ...(input.archivable === true ? ARCHIVE_COLUMNS : []),
    ...(input.archiveReason === true ? [ARCHIVE_REASON_COLUMN] : []),
  ];
  return `model ${input.model} {
${alignedColumns(columns)}

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("${input.table}")
}
`;
}
