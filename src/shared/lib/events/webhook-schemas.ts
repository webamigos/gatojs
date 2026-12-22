import { z } from "zod";
import { findEventSchema, type DeclaredEvents } from "./event-scope";
import { webhookEventNames, type WebhookEventCatalog } from "./webhook-events";

export type WebhookSchemaSnapshot = Record<string, unknown>;

export type BreakingChangeKind =
  | "event-removed"
  | "property-removed"
  | "type-changed"
  | "became-required"
  | "new-required"
  | "became-optional"
  | "became-nullable"
  | "enum-value-removed";

export interface BreakingChange {
  event: string;
  path: string;
  change: BreakingChangeKind;
}

export interface MarkedBreakingChange extends BreakingChange {
  previouslyDeprecated: boolean;
}

type JsonObject = Record<string, unknown>;

type SchemaChange = Omit<MarkedBreakingChange, "event">;

interface Variant {
  type: string | undefined;
  values: readonly string[] | undefined;
  schema: JsonObject;
}

const NULL_TYPE = "null";
const STRUCTURED_TYPES = ["object", "array"];

export function webhookSchemaSnapshot({
  catalog,
  ...declared
}: DeclaredEvents & { catalog: WebhookEventCatalog }): WebhookSchemaSnapshot {
  const deprecatedEvents = new Set(
    catalog.events
      .filter(({ webhookDeprecated }) => webhookDeprecated !== undefined)
      .map(({ key }) => key),
  );
  return Object.fromEntries(
    webhookEventNames(catalog).map((name) => {
      const schema = findEventSchema(declared, name);
      if (schema === undefined) {
        throw new Error(`webhook event ${name} is not declared on the bus`);
      }
      const jsonSchema = z.toJSONSchema(schema);
      return [
        name,
        deprecatedEvents.has(name)
          ? { ...jsonSchema, deprecated: true }
          : jsonSchema,
      ];
    }),
  );
}

function asObject(value: unknown): JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function isDeprecated(schema: unknown): boolean {
  return asObject(schema).deprecated === true;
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

function variantsOf(value: unknown): Variant[] {
  const schema = asObject(value);
  const union = [schema.anyOf, schema.oneOf].find(Array.isArray);
  if (union !== undefined) {
    return union.flatMap(variantsOf);
  }
  const values = allowedValues(schema);
  return typesOf(schema, values).map((type) => ({
    type,
    values: values
      ?.filter((allowed) => allowed !== null)
      .map((allowed) => JSON.stringify(allowed)),
    schema,
  }));
}

function haveSameTypes(
  previous: readonly Variant[],
  current: readonly Variant[],
): boolean {
  const previousTypes = new Set(previous.map(({ type }) => type));
  const currentTypes = new Set(current.map(({ type }) => type));
  return (
    previousTypes.size === currentTypes.size &&
    [...previousTypes].every((type) => currentTypes.has(type))
  );
}

function gainsStructuredVariant(
  previous: readonly Variant[],
  current: readonly Variant[],
): boolean {
  const countOf = (variants: readonly Variant[], structuredType: string) =>
    variants.filter(({ type }) => type === structuredType).length;
  return STRUCTURED_TYPES.some(
    (type) => countOf(current, type) > countOf(previous, type),
  );
}

function losesValue(
  previous: readonly Variant[],
  current: readonly Variant[],
): boolean {
  const isStillAllowed = (value: string) =>
    current.some(({ values }) => values?.includes(value));
  return previous.some(({ type, values }) => {
    const acceptsAnyValue = current.some(
      (variant) => variant.type === type && variant.values === undefined,
    );
    return (
      !acceptsAnyValue && (values ?? []).some((value) => !isStillAllowed(value))
    );
  });
}

function requiredNames({ required }: JsonObject): ReadonlySet<unknown> {
  return new Set(Array.isArray(required) ? required : undefined);
}

function requirednessChange(
  wasRequired: boolean,
  isRequired: boolean,
): BreakingChangeKind | undefined {
  if (wasRequired === isRequired) {
    return undefined;
  }
  return isRequired ? "became-required" : "became-optional";
}

function compareProperties(
  path: string,
  previous: JsonObject,
  current: JsonObject,
): SchemaChange[] {
  const previousProperties = asObject(previous.properties);
  const currentProperties = asObject(current.properties);
  const previousRequired = requiredNames(previous);
  const currentRequired = requiredNames(current);
  const pathOf = (name: string) => (path === "" ? name : `${path}.${name}`);

  const changed = Object.entries(previousProperties).flatMap(
    ([name, schema]): SchemaChange[] => {
      const at = {
        path: pathOf(name),
        previouslyDeprecated: isDeprecated(schema),
      };
      if (!Object.hasOwn(currentProperties, name)) {
        return [{ ...at, change: "property-removed" }];
      }
      const change = requirednessChange(
        previousRequired.has(name),
        currentRequired.has(name),
      );
      return [
        ...(change === undefined ? [] : [{ ...at, change }]),
        ...compareSchemas(at.path, schema, currentProperties[name]),
      ];
    },
  );
  const added = Object.keys(currentProperties)
    .filter(
      (name) =>
        !Object.hasOwn(previousProperties, name) && currentRequired.has(name),
    )
    .map((name): SchemaChange => ({
      path: pathOf(name),
      change: "new-required",
      previouslyDeprecated: false,
    }));
  return [...changed, ...added];
}

function compareVariants(
  path: string,
  previous: Variant,
  current: Variant,
): SchemaChange[] {
  if (previous.type === "object") {
    return compareProperties(path, previous.schema, current.schema);
  }
  if (previous.type === "array") {
    return compareSchemas(
      `${path}[]`,
      previous.schema.items,
      current.schema.items,
    );
  }
  return [];
}

function compareWithClosestVariant(
  path: string,
  previous: Variant,
  current: readonly Variant[],
): SchemaChange[] {
  return current
    .filter(({ type }) => type === previous.type)
    .map((variant) => compareVariants(path, previous, variant))
    .reduce((closest, changes) =>
      changes.length < closest.length ? changes : closest,
    );
}

function compareSchemas(
  path: string,
  previous: unknown,
  current: unknown,
): SchemaChange[] {
  const isNull = ({ type }: Variant) => type === NULL_TYPE;
  const previousVariants = variantsOf(previous);
  const currentVariants = variantsOf(current);
  const previousValues = previousVariants.filter((v) => !isNull(v));
  const currentValues = currentVariants.filter((v) => !isNull(v));
  const report = (change: BreakingChangeKind): SchemaChange => ({
    path,
    change,
    previouslyDeprecated: isDeprecated(previous),
  });

  if (
    !haveSameTypes(previousValues, currentValues) ||
    gainsStructuredVariant(previousValues, currentValues)
  ) {
    return [report("type-changed")];
  }
  const becameNullable =
    currentVariants.some(isNull) && !previousVariants.some(isNull);
  return [
    ...(becameNullable ? [report("became-nullable")] : []),
    ...(losesValue(previousValues, currentValues)
      ? [report("enum-value-removed")]
      : []),
    ...previousValues.flatMap((variant) =>
      compareWithClosestVariant(path, variant, currentValues),
    ),
  ];
}

function mergeRepeated(changes: readonly SchemaChange[]): SchemaChange[] {
  const merged = new Map<string, SchemaChange>();
  for (const change of changes) {
    const key = JSON.stringify([change.path, change.change]);
    const earlier = merged.get(key);
    merged.set(key, {
      ...change,
      previouslyDeprecated:
        change.previouslyDeprecated && earlier?.previouslyDeprecated !== false,
    });
  }
  return [...merged.values()];
}

export function markedBreakingChanges(
  previous: WebhookSchemaSnapshot,
  current: WebhookSchemaSnapshot,
): MarkedBreakingChange[] {
  return Object.entries(previous).flatMap(
    ([event, schema]): MarkedBreakingChange[] => {
      if (!Object.hasOwn(current, event)) {
        return [
          {
            event,
            path: "",
            change: "event-removed",
            previouslyDeprecated: isDeprecated(schema),
          },
        ];
      }
      return mergeRepeated(compareSchemas("", schema, current[event])).map(
        (change) => ({ event, ...change }),
      );
    },
  );
}

export function breakingChanges(
  previous: WebhookSchemaSnapshot,
  current: WebhookSchemaSnapshot,
): BreakingChange[] {
  return markedBreakingChanges(previous, current).map(
    ({ event, path, change }) => ({ event, path, change }),
  );
}

export function describeBreakingChange({
  event,
  path,
  change,
}: BreakingChange): string {
  const target = path === "" ? event : `${event} ${path}`;
  return `webhook payload ${target}: ${change}`;
}
