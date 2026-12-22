import type { ScopeDataModel, ScopeField } from "./organization-scope-check";

const MODEL_START = /^\s*model\s+(\w+)\s*\{/;
const BLOCK_END = /^\s*\}/;
const FIELD = /^\s*(\w+)\s+\w+(\[\])?/;

function fieldKey(model: string, field: string): string {
  return `${model}.${field}`;
}

function readListFlags(inlineSchema: string): Map<string, boolean> {
  const flags = new Map<string, boolean>();
  let model: string | undefined;
  for (const line of inlineSchema.split("\n")) {
    const started = MODEL_START.exec(line)?.[1];
    if (started !== undefined || BLOCK_END.test(line)) {
      model = started;
      continue;
    }
    const field = FIELD.exec(line);
    if (model === undefined || field?.[1] === undefined) {
      continue;
    }
    const key = fieldKey(model, field[1]);
    // WHY: a block comment can hold an old copy of a field; a list seen anywhere stays a list,
    // because the guard lets a to-one relation pass without a filter.
    flags.set(key, flags.get(key) === true || field[2] !== undefined);
  }
  return flags;
}

export function withRelationCardinality(
  dataModel: ScopeDataModel,
  inlineSchema: string,
): ScopeDataModel {
  const flags = readListFlags(inlineSchema);
  const describeField = (model: string, field: ScopeField): ScopeField => {
    const isList = flags.get(fieldKey(model, field.name));
    return field.kind === "object" && isList !== undefined
      ? { ...field, isList }
      : field;
  };
  return Object.fromEntries(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      { fields: fields.map((field) => describeField(model, field)) },
    ]),
  );
}
