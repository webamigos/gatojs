export type JsonObject = Record<string, unknown>;

export interface SchemaNode {
  root: JsonObject;
  value: unknown;
}

export interface ResolvedSchema {
  target: JsonObject;
  schema: JsonObject;
}

export interface SchemaPart {
  suffix: string;
  isRequired?: boolean;
  node: SchemaNode;
}

export interface Variant {
  type: string | undefined;
  parts: readonly SchemaPart[];
  values: readonly string[] | undefined;
  root: JsonObject;
  schema: JsonObject;
}

export interface ObjectShape {
  properties: JsonObject;
  required: ReadonlySet<unknown>;
  otherProperties: SchemaNode;
}

export const NULL_TYPE = "null";
const ROOT_REF = "#";
const DEFINITION_PREFIX = "#/$defs/";

export function asObject(value: unknown): JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function referenced(root: JsonObject, ref: string): JsonObject {
  if (ref === ROOT_REF) {
    return root;
  }
  const name = ref
    .slice(DEFINITION_PREFIX.length)
    .replaceAll("~1", "/")
    .replaceAll("~0", "~");
  return asObject(asObject(root.$defs)[name]);
}

export function resolveSchema({ root, value }: SchemaNode): ResolvedSchema {
  const followed = new Set<string>();
  let target = asObject(value);
  let schema = target;
  while (typeof target.$ref === "string" && !followed.has(target.$ref)) {
    followed.add(target.$ref);
    target = referenced(root, target.$ref);
    // WHY: the marker of the root retires the event, not a property that refers to it.
    const inherited =
      target === root ? { ...root, deprecated: undefined } : target;
    schema = { ...inherited, ...schema };
  }
  return { target, schema };
}

export function isDeprecated(node: SchemaNode): boolean {
  return resolveSchema(node).schema.deprecated === true;
}

function allowsNothing(value: unknown, { not }: JsonObject): boolean {
  return (
    value === false ||
    (not !== undefined && Object.keys(asObject(not)).length === 0)
  );
}

function allowedValues(schema: JsonObject): readonly unknown[] | undefined {
  if (Object.hasOwn(schema, "const")) {
    return [schema.const];
  }
  return Array.isArray(schema.enum) ? schema.enum : undefined;
}

function typeOfValue(value: unknown): string {
  return value === null ? NULL_TYPE : typeof value;
}

function typesOf(
  { type }: JsonObject,
  values: readonly unknown[] | undefined,
): readonly Variant["type"][] {
  if (typeof type === "string") {
    return [type];
  }
  if (Array.isArray(type)) {
    return type.map(String);
  }
  return values === undefined
    ? [undefined]
    : [...new Set(values.map(typeOfValue))];
}

function shapeOf(
  root: JsonObject,
  { prefixItems, items, minItems, allOf }: JsonObject,
  type: Variant["type"],
): Pick<Variant, "type" | "parts"> {
  if (type === undefined && Array.isArray(allOf)) {
    return {
      type: `all of ${allOf.length}`,
      parts: allOf.map((value) => ({ suffix: "", node: { root, value } })),
    };
  }
  if (type !== "array") {
    return { type, parts: [] };
  }
  const otherItems = { suffix: "[]", node: { root, value: items } };
  if (!Array.isArray(prefixItems)) {
    return { type, parts: [otherItems] };
  }
  const listedItems = prefixItems.map((value, index) => ({
    suffix: `[${index}]`,
    isRequired: index < Number(minItems ?? 0),
    node: { root, value },
  }));
  return {
    type: `array of ${prefixItems.length}`,
    parts: [...listedItems, otherItems],
  };
}

function variantsWithin(
  { root, value }: SchemaNode,
  entered: ReadonlySet<JsonObject>,
): Variant[] {
  const { target, schema } = resolveSchema({ root, value });
  if (allowsNothing(value, schema) || entered.has(target)) {
    return [];
  }
  const union = [schema.anyOf, schema.oneOf].find(Array.isArray);
  if (union !== undefined) {
    const inside = new Set([...entered, target]);
    return union.flatMap((member) =>
      variantsWithin({ root, value: member }, inside),
    );
  }
  const values = allowedValues(schema);
  return typesOf(schema, values).map((type) => ({
    ...shapeOf(root, schema, type),
    values: values
      ?.filter(
        (allowed) =>
          allowed !== null &&
          (schema.type !== undefined || typeOfValue(allowed) === type),
      )
      .map((allowed) => JSON.stringify(allowed)),
    root,
    schema,
  }));
}

export function variantsOf(node: SchemaNode): Variant[] {
  return variantsWithin(node, new Set());
}

function listedKeys(node: SchemaNode): readonly string[] | undefined {
  const listed = variantsOf(node).map(({ values }) => values);
  return listed.every((values) => values !== undefined)
    ? listed.flatMap((values) =>
        values.map((value) => String(JSON.parse(value))),
      )
    : undefined;
}

export function objectShapeOf({ root, schema }: Variant): ObjectShape {
  const keys = listedKeys({ root, value: schema.propertyNames });
  const patterns = Object.entries(asObject(schema.patternProperties)).map(
    ([pattern, value]) => [`/${pattern}/`, value],
  );
  return {
    properties: {
      ...Object.fromEntries(
        (keys ?? []).map((key) => [key, schema.additionalProperties]),
      ),
      ...Object.fromEntries(patterns),
      ...asObject(schema.properties),
    },
    required: new Set(
      Array.isArray(schema.required) ? schema.required : undefined,
    ),
    otherProperties: {
      root,
      value: keys === undefined ? schema.additionalProperties : false,
    },
  };
}
