import { isRedactedKey } from "@/shared/lib/redaction/sensitive-keys";
import type { TransitionInputDefinition } from "../define-workflow";
import { jsonSchemaOf, type JsonSchema } from "./transition-json-schema";

const ORDINARY_WORDS =
  /(?:[Pp]assed|[Pp]assports?|[Pp]assengers?|[Ss]ecretary)(?![a-z])/g;

const DEFINITION_PREFIX = "#/$defs/";

// WHY: these words contain "pass" or "secret". A log can hide too much, but a field that cannot
// be kept has no way out. `isRedactedKey` drops `_`, so the underscore only keeps the words apart
// for the `key` and `id` endings.
function looksLikeSecret(name: string): boolean {
  return isRedactedKey(name.replace(ORDINARY_WORDS, "_"));
}

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null;
}

function partsOf({
  items,
  prefixItems,
  additionalProperties,
  anyOf,
  oneOf,
  allOf,
}: JsonSchema): JsonSchema[] {
  return [items, prefixItems, additionalProperties, anyOf, oneOf, allOf]
    .flat()
    .filter(isSchema);
}

function namesOf({ properties = {}, propertyNames }: JsonSchema): string[] {
  const keysOfMap = isSchema(propertyNames) ? (propertyNames.enum ?? []) : [];
  return [...Object.keys(properties), ...keysOfMap.map(String)];
}

function secretInside(
  root: JsonSchema,
  schema: JsonSchema,
  path: string,
  visited: Set<string>,
): string | undefined {
  const { $ref: reference, properties = {} } = schema;
  if (reference !== undefined) {
    if (visited.has(reference)) {
      return undefined;
    }
    visited.add(reference);
    const target = reference.startsWith(DEFINITION_PREFIX)
      ? root.$defs?.[reference.slice(DEFINITION_PREFIX.length)]
      : root;
    return isSchema(target)
      ? secretInside(root, target, path, visited)
      : undefined;
  }
  const secret = namesOf(schema).find(looksLikeSecret);
  if (secret !== undefined) {
    return `${path}.${secret}`;
  }
  const inside: [string, JsonSchema][] = [
    ...partsOf(schema).map((part): [string, JsonSchema] => [path, part]),
    ...Object.entries(properties)
      .filter((entry): entry is [string, JsonSchema] => isSchema(entry[1]))
      .map(([name, property]): [string, JsonSchema] => [
        `${path}.${name}`,
        property,
      ]),
  ];
  return firstFound(inside, ([innerPath, part]) =>
    secretInside(root, part, innerPath, visited),
  );
}

function firstFound<Item>(
  items: readonly Item[],
  find: (item: Item) => string | undefined,
): string | undefined {
  for (const item of items) {
    const found = find(item);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

export function keptSecret({
  schema,
  keep = [],
}: Pick<TransitionInputDefinition, "schema" | "keep">): string | undefined {
  const secret = keep.find(looksLikeSecret);
  if (secret !== undefined) {
    return secret;
  }
  // WHY: a transform hides the names of its result, and then the names before it are the only hint.
  const roots = [jsonSchemaOf(schema, "output"), jsonSchemaOf(schema, "input")];
  return firstFound(roots, (root) => {
    const visited = new Set<string>();
    return firstFound(keep, (name) => {
      const property = root.properties?.[name];
      return isSchema(property)
        ? secretInside(root, property, name, visited)
        : undefined;
    });
  });
}
