import { z } from "zod";

type Schema = z.core.$ZodType;

const UNDECLARED = "*";

function isIndexOf(value: unknown, segment: PropertyKey): boolean {
  return (
    Array.isArray(value) &&
    typeof segment === "number" &&
    Object.hasOwn(value, segment)
  );
}

function declaredSchema(
  schema: Schema,
  segment: PropertyKey,
  value: unknown,
): Schema | undefined {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return declaredSchema(schema.unwrap(), segment, value);
  }
  if (schema instanceof z.ZodPipe) {
    const { in: input, out: output } = schema;
    return declaredSchema(
      input instanceof z.ZodTransform ? output : input,
      segment,
      value,
    );
  }
  if (schema instanceof z.ZodObject) {
    const fields = new Map<PropertyKey, Schema>(Object.entries(schema.shape));
    return fields.get(segment);
  }
  if (schema instanceof z.ZodArray && isIndexOf(value, segment)) {
    return schema.element;
  }
  return undefined;
}

// WHY: a path can hold a key of the imported data, such as an email address in a record, so only
// names from the schema and indexes of a list in the row are shown. An unknown kind of schema declares nothing.
export function problemField(
  row: Schema,
  path: readonly PropertyKey[],
  source: unknown,
): string {
  const shown: string[] = [];
  let schema = row;
  let value = source;
  for (const segment of path) {
    const declared = declaredSchema(schema, segment, value);
    if (declared === undefined) {
      return [...shown, UNDECLARED].join(".");
    }
    shown.push(String(segment));
    schema = declared;
    value = Reflect.get(Object(value), segment);
  }
  return shown.join(".");
}
