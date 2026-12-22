import { z } from "zod";
import { findEventSchema, type DeclaredEvents } from "./event-scope";
import { webhookEventNames, type WebhookEventCatalog } from "./webhook-events";
import {
  asObject,
  isDeprecated,
  NULL_TYPE,
  objectShapeOf,
  resolveSchema,
  variantsOf,
  type JsonObject,
  type ObjectShape,
  type SchemaNode,
  type Variant,
} from "./webhook-schema-variants";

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

type SchemaChange = Omit<MarkedBreakingChange, "event">;

const OTHER_PROPERTIES = "*";

interface ComparedPair {
  previous: JsonObject;
  current: JsonObject;
}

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
  const countOf = (variants: readonly Variant[], structuredType: unknown) =>
    variants.filter(({ type }) => type === structuredType).length;
  return current.some(
    ({ type, structure }) =>
      structure !== undefined &&
      countOf(current, type) > countOf(previous, type),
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

function requirednessChange(
  wasRequired: boolean,
  isRequired: boolean,
): BreakingChangeKind | undefined {
  if (wasRequired === isRequired) {
    return undefined;
  }
  return isRequired ? "became-required" : "became-optional";
}

function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function acceptsAnyType(variants: readonly Variant[]): boolean {
  return variants.some(({ type }) => type === undefined);
}

class PayloadComparison {
  private readonly open: ComparedPair[] = [];

  schemas(
    path: string,
    previous: SchemaNode,
    current: SchemaNode,
  ): SchemaChange[] {
    const pair = {
      previous: resolveSchema(previous).target,
      current: resolveSchema(current).target,
    };
    const isRepeated = this.open.some(
      (compared) =>
        compared.previous === pair.previous &&
        compared.current === pair.current,
    );
    if (isRepeated) {
      return [];
    }
    this.open.push(pair);
    const changes = this.resolvedSchemas(path, previous, current);
    this.open.pop();
    return changes;
  }

  private resolvedSchemas(
    path: string,
    previous: SchemaNode,
    current: SchemaNode,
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
        this.closestVariant(path, variant, currentValues),
      ),
    ];
  }

  private closestVariant(
    path: string,
    previous: Variant,
    current: readonly Variant[],
  ): SchemaChange[] {
    return current
      .filter(({ type }) => type === previous.type)
      .map((variant) => this.variants(path, previous, variant))
      .reduce((closest, changes) =>
        changes.length < closest.length ? changes : closest,
      );
  }

  private variants(
    path: string,
    previous: Variant,
    current: Variant,
  ): SchemaChange[] {
    switch (previous.structure) {
      case "object":
        return this.objects(path, previous, current);
      case "array":
        return this.items(path, previous, current);
      case "tuple":
        return this.tuples(path, previous, current);
      case "intersection":
        return this.members("allOf", () => path, previous, current);
      case undefined:
        return [];
    }
  }

  private items(
    path: string,
    previous: Variant,
    current: Variant,
  ): SchemaChange[] {
    return this.schemas(
      `${path}[]`,
      { root: previous.root, value: previous.schema.items },
      { root: current.root, value: current.schema.items },
    );
  }

  private members(
    keyword: "allOf" | "prefixItems",
    pathOf: (index: number) => string,
    previous: Variant,
    current: Variant,
  ): SchemaChange[] {
    const currentMembers = arrayOf(current.schema[keyword]);
    return arrayOf(previous.schema[keyword]).flatMap((value, index) =>
      this.schemas(
        pathOf(index),
        { root: previous.root, value },
        { root: current.root, value: currentMembers[index] },
      ),
    );
  }

  private tuples(
    path: string,
    previous: Variant,
    current: Variant,
  ): SchemaChange[] {
    const pathOf = (index: number) => `${path}[${index}]`;
    const isRequired = ({ schema }: Variant, index: number) =>
      index < Number(schema.minItems ?? 0);
    const requiredness = arrayOf(previous.schema.prefixItems).flatMap(
      (value, index): SchemaChange[] => {
        const change = requirednessChange(
          isRequired(previous, index),
          isRequired(current, index),
        );
        const previouslyDeprecated = isDeprecated({
          root: previous.root,
          value,
        });
        return change === undefined
          ? []
          : [{ path: pathOf(index), change, previouslyDeprecated }];
      },
    );
    return [
      ...requiredness,
      ...this.members("prefixItems", pathOf, previous, current),
      ...this.items(path, previous, current),
    ];
  }

  private objects(
    path: string,
    previousVariant: Variant,
    currentVariant: Variant,
  ): SchemaChange[] {
    const previous = objectShapeOf(previousVariant);
    const current = objectShapeOf(currentVariant);
    const pathOf = (name: string) => (path === "" ? name : `${path}.${name}`);
    const others = variantsOf(previous.otherProperties);
    return [
      ...this.keptProperties(pathOf, previous, current),
      ...this.addedProperties(pathOf, previous, current, others),
      ...(others.length === 0
        ? []
        : this.schemas(
            pathOf(OTHER_PROPERTIES),
            previous.otherProperties,
            current.otherProperties,
          )),
    ];
  }

  private keptProperties(
    pathOf: (name: string) => string,
    previous: ObjectShape,
    current: ObjectShape,
  ): SchemaChange[] {
    return Object.entries(previous.properties).flatMap(
      ([name, value]): SchemaChange[] => {
        const property = { root: previous.otherProperties.root, value };
        const at = {
          path: pathOf(name),
          previouslyDeprecated: isDeprecated(property),
        };
        if (!Object.hasOwn(current.properties, name)) {
          return [{ ...at, change: "property-removed" }];
        }
        const change = requirednessChange(
          previous.required.has(name),
          current.required.has(name),
        );
        return [
          ...(change === undefined ? [] : [{ ...at, change }]),
          ...this.schemas(at.path, property, {
            root: current.otherProperties.root,
            value: current.properties[name],
          }),
        ];
      },
    );
  }

  private addedProperties(
    pathOf: (name: string) => string,
    previous: ObjectShape,
    current: ObjectShape,
    previousOthers: readonly Variant[],
  ): SchemaChange[] {
    const hadTypedOthers =
      previousOthers.length > 0 && !acceptsAnyType(previousOthers);
    return Object.entries(current.properties)
      .filter(([name]) => !Object.hasOwn(previous.properties, name))
      .flatMap(([name, value]): SchemaChange[] => {
        const path = pathOf(name);
        return [
          ...(current.required.has(name)
            ? [
                {
                  path,
                  change: "new-required" as const,
                  previouslyDeprecated: false,
                },
              ]
            : []),
          ...(hadTypedOthers
            ? this.schemas(path, previous.otherProperties, {
                root: current.otherProperties.root,
                value,
              })
            : []),
        ];
      });
  }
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
            previouslyDeprecated: asObject(schema).deprecated === true,
          },
        ];
      }
      const changes = new PayloadComparison().schemas(
        "",
        { root: asObject(schema), value: schema },
        { root: asObject(current[event]), value: current[event] },
      );
      return mergeRepeated(changes).map((change) => ({ event, ...change }));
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
