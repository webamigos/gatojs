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

export function modelTemplate(input: { model: string; table: string }): string {
  return `model ${input.model} {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("${input.table}")
}
`;
}
