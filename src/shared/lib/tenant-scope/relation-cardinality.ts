import type {
  RelationFacts,
  ScopeDataModel,
  ScopeField,
} from "./organization-scope-model";

const STRING_OR_COMMENT = /"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//g;
const MODEL_BLOCK = /model (\w+) \{([^}]*)\}/g;
const FIELD = /(\w+)\s+\w+(\[\])?/;
const FOREIGN_KEY_ARGUMENT = "fields:";
const ORGANIZATION_KEY_ARGUMENT = "fields: [organizationId]";

type SchemaFields = ReadonlyMap<string, RelationFacts>;

function fieldKey(
  model: string | undefined,
  field: string | undefined,
): string {
  return `${model}.${field}`;
}

// WHY: strings are matched together with comments, so a comment sign inside a string starts no
// comment; without both, every brace left in the text opens or closes a block.
function withoutStringsAndComments(inlineSchema: string): string {
  return inlineSchema.replace(STRING_OR_COMMENT, "");
}

function readSchemaFields(inlineSchema: string): SchemaFields {
  const fields = new Map<string, RelationFacts>();
  const blocks = withoutStringsAndComments(inlineSchema).matchAll(MODEL_BLOCK);
  for (const [, model, body] of blocks) {
    for (const line of String(body).split("\n")) {
      const field = FIELD.exec(line);
      if (field === null) {
        continue;
      }
      fields.set(fieldKey(model, field[1]), {
        isList: field[2] !== undefined,
        holdsForeignKey: line.includes(FOREIGN_KEY_ARGUMENT),
        holdsOrganizationKey: line.includes(ORGANIZATION_KEY_ARGUMENT),
      });
    }
  }
  return fields;
}

function oppositeFacts(
  dataModel: ScopeDataModel,
  schemaFields: SchemaFields,
  model: string,
  field: ScopeField,
): RelationFacts | undefined {
  const opposite = dataModel[field.type]?.fields.find(
    ({ name, type, relationName }) =>
      type === model &&
      relationName === field.relationName &&
      (field.type !== model || name !== field.name),
  );
  return opposite && schemaFields.get(fieldKey(field.type, opposite.name));
}

export function withRelationCardinality(
  dataModel: ScopeDataModel,
  inlineSchema: string,
): ScopeDataModel {
  const schemaFields = readSchemaFields(inlineSchema);
  const describeField = (model: string, field: ScopeField): ScopeField => {
    const facts = schemaFields.get(fieldKey(model, field.name));
    if (field.kind !== "object" || facts === undefined) {
      return field;
    }
    return {
      ...field,
      ...facts,
      opposite: oppositeFacts(dataModel, schemaFields, model, field),
    };
  };
  return Object.fromEntries(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      { fields: fields.map((field) => describeField(model, field)) },
    ]),
  );
}
