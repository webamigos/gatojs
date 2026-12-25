export interface PrismaSchemaFile {
  path: string;
  text: string;
}

interface PrismaField {
  name: string;
  type: string;
  attributes: string;
}

interface PrismaModel {
  name: string;
  path: string;
  fields: PrismaField[];
}

const BETTER_AUTH_MODELS: ReadonlySet<string> = new Set([
  "User",
  "Session",
  "Account",
  "Verification",
  "Organization",
  "Member",
  "Invitation",
  "TwoFactor",
  "Jwks",
  "OauthClient",
  "OauthResource",
  "OauthClientResource",
  "OauthRefreshToken",
  "OauthAccessToken",
  "OauthConsent",
  "OauthClientAssertion",
]);

const MODEL_BLOCK = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
const FIELD_LINE = /^\s*(\w+)\s+(\w+)(?:\[\]|\?)?\s*(.*)$/;
const RELATION_COLUMNS =
  /@relation\([^)]*?fields:\s*\[([^\]]*)\][^)]*?references:\s*\[([^\]]*)\]/;
const ID_ATTRIBUTE = /(^|\s)@id(\s|$)/;
const UUID_ATTRIBUTE = /(^|\s)@db\.Uuid(\s|$)/;

function parseFields(body: string): PrismaField[] {
  return body.split("\n").flatMap((line) => {
    const trimmed = line.trim();
    if (
      trimmed === "" ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("@@")
    ) {
      return [];
    }
    const match = FIELD_LINE.exec(line);
    return match
      ? [{ name: match[1], type: match[2], attributes: match[3] }]
      : [];
  });
}

function parseModels(files: PrismaSchemaFile[]): PrismaModel[] {
  return files.flatMap((file) =>
    [...file.text.matchAll(MODEL_BLOCK)].map((match) => ({
      name: match[1],
      path: file.path,
      fields: parseFields(match[2]),
    })),
  );
}

function idField(model: PrismaModel): PrismaField | undefined {
  return model.fields.find((field) => ID_ATTRIBUTE.test(field.attributes));
}

function splitColumns(list: string): string[] {
  return list
    .split(",")
    .map((column) => column.trim())
    .filter((column) => column !== "");
}

function idViolation(model: PrismaModel): string[] {
  const field = idField(model);
  if (!field) {
    return [];
  }
  const isBetterAuthModel = BETTER_AUTH_MODELS.has(model.name);
  const version = isBetterAuthModel ? 4 : 7;
  const isValid =
    field.type === "String" &&
    field.attributes.includes(`@default(uuid(${version}))`) &&
    UUID_ATTRIBUTE.test(field.attributes);
  if (isValid) {
    return [];
  }
  const suffix = isBetterAuthModel ? " (better-auth model)" : "";
  return [
    `${model.path}: ${model.name}.${field.name} must be String @id @default(uuid(${version})) @db.Uuid${suffix}`,
  ];
}

function foreignKeyViolations(
  model: PrismaModel,
  modelsByName: Map<string, PrismaModel>,
): string[] {
  return model.fields.flatMap((relationField) => {
    const relation = RELATION_COLUMNS.exec(relationField.attributes);
    const target = modelsByName.get(relationField.type);
    if (!relation || !target) {
      return [];
    }
    const targetIdName = idField(target)?.name;
    const references = splitColumns(relation[2]);
    return splitColumns(relation[1]).flatMap((column, index) => {
      const referenced = references[index];
      const foreignKey = model.fields.find((field) => field.name === column);
      if (
        referenced !== targetIdName ||
        !foreignKey ||
        UUID_ATTRIBUTE.test(foreignKey.attributes)
      ) {
        return [];
      }
      return [
        `${model.path}: ${model.name}.${column} references ${target.name}.${referenced} and must be @db.Uuid`,
      ];
    });
  });
}

const UNRELATED_ID_COLUMNS: ReadonlyMap<string, readonly string[]> = new Map([
  ["Session", ["activeOrganizationId", "impersonatedBy"]],
  ["AuditLog", ["impersonatedBy"]],
  ["AccountAuditLog", ["impersonatedBy"]],
  ["OauthRefreshToken", ["sessionId"]],
  ["OauthAccessToken", ["sessionId"]],
]);

function unrelatedIdColumnViolations(model: PrismaModel): string[] {
  const columns = UNRELATED_ID_COLUMNS.get(model.name) ?? [];
  return model.fields
    .filter(
      (field) =>
        columns.includes(field.name) && !UUID_ATTRIBUTE.test(field.attributes),
    )
    .map(
      (field) => `${model.path}: ${model.name}.${field.name} must be @db.Uuid`,
    );
}

export function findIdViolations(files: PrismaSchemaFile[]): string[] {
  const models = parseModels(files);
  const modelsByName = new Map(models.map((model) => [model.name, model]));
  return models.flatMap((model) => [
    ...idViolation(model),
    ...foreignKeyViolations(model, modelsByName),
    ...unrelatedIdColumnViolations(model),
  ]);
}
