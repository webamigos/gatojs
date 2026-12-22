import type { ScopeDataModel, ScopeField } from "./organization-scope-check";

const STRING_OR_COMMENT = /"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//g;
const MODEL_BLOCK = /model (\w+) \{([^}]*)\}/g;
const FIELD = /(\w+)\s+\w+(\[\])?/;
const FOREIGN_KEY_ARGUMENT = "fields:";

interface FieldText {
  isList: boolean;
  holdsForeignKey: boolean;
}

type SchemaFields = ReadonlyMap<string, FieldText>;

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
  const fields = new Map<string, FieldText>();
  const blocks = withoutStringsAndComments(inlineSchema).matchAll(MODEL_BLOCK);
  for (const [, model, body] of blocks) {
    for (const line of String(body).split("\n")) {
      const field = FIELD.exec(line);
      fields.set(fieldKey(model, field?.[1]), {
        isList: field?.[2] !== undefined,
        holdsForeignKey: line.includes(FOREIGN_KEY_ARGUMENT),
      });
    }
  }
  return fields;
}

function oppositeFieldText(
  dataModel: ScopeDataModel,
  schemaFields: SchemaFields,
  model: string,
  field: ScopeField,
): FieldText | undefined {
  const opposite = dataModel[field.type]?.fields.find(
    ({ type, relationName }) =>
      type === model && relationName === field.relationName,
  );
  return opposite && schemaFields.get(fieldKey(field.type, opposite.name));
}

export function withRelationCardinality(
  dataModel: ScopeDataModel,
  inlineSchema: string,
): ScopeDataModel {
  const schemaFields = readSchemaFields(inlineSchema);
  const describeField = (model: string, field: ScopeField): ScopeField => {
    const text = schemaFields.get(fieldKey(model, field.name));
    if (field.kind !== "object" || text === undefined) {
      return field;
    }
    const opposite = oppositeFieldText(dataModel, schemaFields, model, field);
    return {
      ...field,
      ...text,
      isOppositeList: opposite?.isList,
      isForeignKeyOpposite: opposite?.holdsForeignKey,
    };
  };
  return Object.fromEntries(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      { fields: fields.map((field) => describeField(model, field)) },
    ]),
  );
}
