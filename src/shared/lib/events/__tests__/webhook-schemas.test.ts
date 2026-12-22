// @vitest-environment node
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ExtensionPoint } from "@/extension-points.generated";
import type { EventMap } from "../define-events";
import {
  breakingChanges,
  describeBreakingChange,
  markedBreakingChanges,
  webhookSchemaSnapshot,
  type BreakingChange,
} from "../webhook-schemas";

const webhook = (
  key: string,
  flags: Pick<ExtensionPoint, "webhookDeprecated"> = {},
): ExtensionPoint => ({
  key,
  module: "a",
  stability: "stable",
  description: "d",
  webhook: true,
  ...flags,
});

const text = { type: "string" };

const object = (
  properties: Record<string, unknown>,
  required: readonly string[] = [],
) => ({ type: "object", properties, required, additionalProperties: false });

const changes = (previous: unknown, current: unknown): BreakingChange[] =>
  breakingChanges({ "a.b": previous }, { "a.b": current });

const published = (payload: EventMap[string]) =>
  webhookSchemaSnapshot({
    catalog: { events: [webhook("a.b")] },
    core: { "a.b": payload },
    events: [],
  });

const payloadChanges = (
  previous: EventMap[string],
  current: EventMap[string],
): BreakingChange[] => breakingChanges(published(previous), published(current));

const valueChanges = (
  previous: z.ZodType,
  current: z.ZodType,
): BreakingChange[] =>
  payloadChanges(z.object({ x: previous }), z.object({ x: current }));

const underX = (change: BreakingChange["change"]) => ({
  event: "a.b",
  path: expect.stringMatching(/^x/),
  change,
});

describe("webhookSchemaSnapshot", () => {
  const snapshot = (
    events: readonly ExtensionPoint[],
    core: EventMap,
    modules: { module: string; value: EventMap }[] = [],
  ) => webhookSchemaSnapshot({ catalog: { events }, core, events: modules });

  it("is the JSON Schema of the payload, under the name of the event", () => {
    expect(
      snapshot([webhook("a.b")], {
        "a.b": z.object({
          id: z.string(),
          note: z.string().optional(),
          previous: z.string().nullable(),
        }),
      }),
    ).toEqual({
      "a.b": {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          id: { type: "string" },
          note: { type: "string" },
          previous: { type: ["string", "null"] },
        },
        required: ["id", "previous"],
        additionalProperties: false,
      },
    });
  });

  it("describes what the bus delivers, so a field with a default is required", () => {
    expect(
      snapshot([webhook("a.b")], {
        "a.b": z.object({ source: z.string().default("app") }),
      }),
    ).toHaveProperty(["a.b", "required"], ["source"]);
  });

  it("covers webhook events of core and of every module, sorted, and no other event", () => {
    const result = snapshot(
      [
        webhook("second.done"),
        { ...webhook("first.internal"), webhook: undefined },
        webhook("first.done"),
        webhook("a.b"),
      ],
      { "a.b": z.object({}), "a.internal": z.object({}) },
      [
        {
          module: "first",
          value: { "first.done": z.object({}), "first.internal": z.object({}) },
        },
        { module: "second", value: { "second.done": z.object({}) } },
      ],
    );
    expect(Object.keys(result)).toEqual(["a.b", "first.done", "second.done"]);
  });

  it("carries the deprecation marker of a field", () => {
    const result = snapshot([webhook("a.b")], {
      "a.b": z.object({
        old: z.string().meta({ deprecated: true }),
        kept: z.string(),
      }),
    });
    expect(result).toHaveProperty(["a.b", "properties"], {
      old: { type: "string", deprecated: true },
      kept: { type: "string" },
    });
    expect(result).not.toHaveProperty(["a.b", "deprecated"]);
  });

  it.each([
    ["with a replacement", "a.c"],
    ["without a replacement", ""],
  ])(
    "marks the root schema of an event deprecated %s",
    (_label, webhookDeprecated) => {
      const result = snapshot(
        [webhook("a.b", { webhookDeprecated }), webhook("a.c")],
        { "a.b": z.object({}), "a.c": z.object({}) },
      );
      expect(result).toHaveProperty(["a.b", "deprecated"], true);
      expect(result).not.toHaveProperty(["a.c", "deprecated"]);
    },
  );

  it.each(["ghost.event", "toString"])(
    "refuses the webhook event %s that nothing declares instead of leaving it out",
    (name) => {
      expect(() => snapshot([webhook(name)], {})).toThrow(
        `webhook event ${name} is not declared on the bus`,
      );
    },
  );
});

describe("breakingChanges", () => {
  const x = object({ x: text }, ["x"]);

  it("accepts a new optional property", () => {
    expect(changes(x, object({ x: text, y: text }, ["x"]))).toEqual([]);
  });

  it("reports a new required property", () => {
    expect(changes(x, object({ x: text, y: text }, ["x", "y"]))).toEqual([
      { event: "a.b", path: "y", change: "new-required" },
    ]);
  });

  it("does not take an inherited name for a property that existed", () => {
    expect(
      changes(x, object({ x: text, constructor: text }, ["x", "constructor"])),
    ).toEqual([{ event: "a.b", path: "constructor", change: "new-required" }]);
    expect(changes(object({ toString: text }), object({}))).toEqual([
      { event: "a.b", path: "toString", change: "property-removed" },
    ]);
  });

  it.each([
    ["required", ["x"]],
    ["optional", []],
  ])("reports a removed %s property once", (_label, required) => {
    expect(changes(object({ x: text }, required), object({}))).toEqual([
      { event: "a.b", path: "x", change: "property-removed" },
    ]);
  });

  it("reports a removed property when the schema has no properties left at all", () => {
    expect(changes(x, { type: "object" })).toEqual([
      { event: "a.b", path: "x", change: "property-removed" },
    ]);
  });

  it.each([
    ["another type", { type: "number" }],
    ["a union with another type", { type: ["string", "number"] }],
    ["an array", { type: "array", items: { type: "string" } }],
    ["an object", { type: "object", properties: {} }],
  ])("reports a property changed to %s", (_label, next) => {
    expect(changes(x, object({ x: next }, ["x"]))).toEqual([
      { event: "a.b", path: "x", change: "type-changed" },
    ]);
  });

  it("reports an optional property whose type changed", () => {
    expect(
      changes(object({ x: text }), object({ x: { type: "number" } })),
    ).toEqual([{ event: "a.b", path: "x", change: "type-changed" }]);
  });

  it("reports a required property made optional", () => {
    expect(changes(x, object({ x: text }))).toEqual([
      { event: "a.b", path: "x", change: "became-optional" },
    ]);
  });

  it("reads a schema without a required list as all optional", () => {
    expect(
      changes(x, { type: "object", properties: { x: { type: "string" } } }),
    ).toEqual([{ event: "a.b", path: "x", change: "became-optional" }]);
  });

  it("reports an optional property made required", () => {
    expect(changes(object({ x: text }), x)).toEqual([
      { event: "a.b", path: "x", change: "became-required" },
    ]);
  });

  it.each([
    ["a type list", { type: ["string", "null"] }],
    ["anyOf", { anyOf: [{ type: "string" }, { type: "null" }] }],
  ])("reports a property made nullable, written as %s", (_label, next) => {
    expect(changes(x, object({ x: next }, ["x"]))).toEqual([
      { event: "a.b", path: "x", change: "became-nullable" },
    ]);
  });

  it("accepts a nullable property that is never null any more", () => {
    expect(
      changes(object({ x: { type: ["string", "null"] } }, ["x"]), x),
    ).toEqual([]);
  });

  it("does not depend on the order of types, enum values and required names", () => {
    expect(
      changes(
        object(
          {
            x: { type: ["string", "null"] },
            role: { type: "string", enum: ["owner", "admin"] },
          },
          ["x", "role"],
        ),
        object(
          {
            role: { enum: ["admin", "owner"], type: "string" },
            x: { type: ["null", "string"] },
          },
          ["role", "x"],
        ),
      ),
    ).toEqual([]);
  });

  describe("enum values", () => {
    const role = (...values: string[]) =>
      object({ role: { type: "string", enum: values } }, ["role"]);

    it("reports a removed value", () => {
      expect(
        changes(role("owner", "admin", "member"), role("owner", "admin")),
      ).toEqual([{ event: "a.b", path: "role", change: "enum-value-removed" }]);
    });

    it("accepts a new value", () => {
      expect(
        changes(
          role("owner", "admin", "member"),
          role("owner", "admin", "member", "viewer"),
        ),
      ).toEqual([]);
    });

    it("reports a value replaced by another one", () => {
      expect(changes(role("owner", "admin"), role("owner", "viewer"))).toEqual([
        { event: "a.b", path: "role", change: "enum-value-removed" },
      ]);
    });

    it("reports a literal replaced by another one", () => {
      expect(
        changes(
          object({ by: { type: "string", const: "actor" } }, ["by"]),
          object({ by: { type: "string", const: "system" } }, ["by"]),
        ),
      ).toEqual([{ event: "a.b", path: "by", change: "enum-value-removed" }]);
    });

    it("reports a value removed from a nullable enum", () => {
      const nullable = (...values: string[]) =>
        object(
          {
            role: {
              anyOf: [{ type: "string", enum: values }, { type: "null" }],
            },
          },
          ["role"],
        );
      expect(changes(nullable("owner", "admin"), nullable("owner"))).toEqual([
        { event: "a.b", path: "role", change: "enum-value-removed" },
      ]);
    });
  });

  describe("nested values", () => {
    const user = (...names: string[]) =>
      object(Object.fromEntries(names.map((name) => [name, text])), names);

    it("reports a property removed from a nested object", () => {
      expect(
        changes(
          object({ user: user("id", "email") }, ["user"]),
          object({ user: user("id") }, ["user"]),
        ),
      ).toEqual([
        { event: "a.b", path: "user.email", change: "property-removed" },
      ]);
    });

    it("reports a new required property of a nested object", () => {
      expect(
        changes(
          object({ user: user("id") }, ["user"]),
          object({ user: user("id", "email") }, ["user"]),
        ),
      ).toEqual([{ event: "a.b", path: "user.email", change: "new-required" }]);
    });

    it("reports a property removed two objects deep", () => {
      expect(
        changes(
          object({ a: object({ b: user("id", "email") }) }),
          object({ a: object({ b: user("id") }) }),
        ),
      ).toEqual([
        { event: "a.b", path: "a.b.email", change: "property-removed" },
      ]);
    });

    it("reports a property removed from a nullable object", () => {
      const nullable = (schema: unknown) =>
        object({ user: { anyOf: [schema, { type: "null" }] } }, ["user"]);
      expect(
        changes(nullable(user("id", "email")), nullable(user("id"))),
      ).toEqual([
        { event: "a.b", path: "user.email", change: "property-removed" },
      ]);
    });

    it("reports another type of the array items", () => {
      expect(
        changes(
          object({ scopes: { type: "array", items: { type: "string" } } }),
          object({ scopes: { type: "array", items: { type: "number" } } }),
        ),
      ).toEqual([{ event: "a.b", path: "scopes[]", change: "type-changed" }]);
    });

    it("reports a property removed from the array items", () => {
      expect(
        changes(
          object({ items: { type: "array", items: user("id", "name") } }),
          object({ items: { type: "array", items: user("id") } }),
        ),
      ).toEqual([
        { event: "a.b", path: "items[].name", change: "property-removed" },
      ]);
    });
  });

  describe("types, enums and unions of a value", () => {
    const value = (schema: unknown) => object({ x: schema }, ["x"]);
    const number = { type: "number" };
    const only = (...values: string[]) => ({ type: "string", enum: values });
    const list = (items: unknown) => ({ type: "array", items });
    const anyOf = (...variants: unknown[]) => ({ anyOf: variants });

    it.each([
      [
        "an enum without a type loses its only number",
        { enum: ["a", 1] },
        { enum: ["a"] },
        "type-changed",
      ],
      [
        "an enum without a type gains null",
        { enum: ["a"] },
        { enum: ["a", null] },
        "became-nullable",
      ],
      [
        "one of two types is swapped for another",
        { type: ["string", "number"] },
        { type: ["string", "boolean"] },
        "type-changed",
      ],
      [
        "one of two types is dropped",
        { type: ["string", "number"] },
        { type: "string" },
        "type-changed",
      ],
      [
        "a variant of any type is dropped",
        anyOf({}, text),
        text,
        "type-changed",
      ],
      [
        "an enum inside a union loses a value",
        anyOf(only("a", "b"), number),
        anyOf(only("a"), number),
        "enum-value-removed",
      ],
      [
        "an array gains a variant with other items",
        list(text),
        anyOf(list(text), list(number)),
        "type-changed",
      ],
    ])("reports the value when %s", (_label, previous, current, change) => {
      expect(changes(value(previous), value(current))).toEqual([
        { event: "a.b", path: "x", change },
      ]);
    });

    it.each([
      [
        "an enum without a type is never null any more",
        { enum: ["a", null] },
        { enum: ["a"] },
      ],
      ["any string is narrowed to an enum", text, only("a")],
      ["an enum is opened to any string", only("a", "b"), text],
      [
        "an enum inside a union is opened to any string",
        anyOf(only("a"), number),
        anyOf(text, number),
      ],
      [
        "an enum gains a variant with another value",
        only("a"),
        anyOf(only("a"), only("b")),
      ],
      [
        "the object variants change their order",
        anyOf(object({ a: text }, ["a"]), object({ b: text }, ["b"])),
        anyOf(object({ b: text }, ["b"]), object({ a: text }, ["a"])),
      ],
      [
        "an object variant covered by the other one is dropped",
        anyOf(object({ a: text }), object({ a: text, b: text })),
        object({ a: text, b: text }),
      ],
    ])("accepts the value when %s", (_label, previous, current) => {
      expect(changes(value(previous), value(current))).toEqual([]);
    });

    it("reports only the value when an object gains another object variant", () => {
      const user = object({ email: text }, ["email"]);
      const bot = object({ name: text }, ["name"]);
      expect(
        changes(
          object({ actor: user }, ["actor"]),
          object({ actor: anyOf(user, bot) }, ["actor"]),
        ),
      ).toEqual([{ event: "a.b", path: "actor", change: "type-changed" }]);
    });

    it("leaves out the removed properties of an object that gains another variant", () => {
      expect(
        changes(
          value(object({ a: text })),
          value(anyOf(object({ b: text }), object({ c: text }))),
        ),
      ).toEqual([{ event: "a.b", path: "x", change: "type-changed" }]);
    });

    it("compares an object variant with the closest current one", () => {
      expect(
        changes(
          value(anyOf(object({ a: text, c: text }), object({ b: text }))),
          value(anyOf(object({ a: text }), object({ b: text }))),
        ),
      ).toEqual([{ event: "a.b", path: "x.c", change: "property-removed" }]);
    });

    it("compares with the first of equally close object variants", () => {
      expect(
        changes(
          value(anyOf(object({ a: text, b: text }), object({ c: text }))),
          value(anyOf(object({ a: text }), object({ b: text }))),
        ),
      ).toEqual([
        { event: "a.b", path: "x.b", change: "property-removed" },
        { event: "a.b", path: "x.c", change: "property-removed" },
      ]);
    });

    it("compares an object variant only with objects", () => {
      expect(
        changes(
          value(anyOf(object({ a: text }), text)),
          value(anyOf(object({ c: text }, ["c"]), text)),
        ),
      ).toEqual([
        { event: "a.b", path: "x.a", change: "property-removed" },
        { event: "a.b", path: "x.c", change: "new-required" },
      ]);
    });
  });

  describe("events", () => {
    it("reports a removed event", () => {
      expect(breakingChanges({ "a.b": x }, {})).toEqual([
        { event: "a.b", path: "", change: "event-removed" },
      ]);
    });

    it("accepts a new event with required properties", () => {
      expect(breakingChanges({}, { "a.b": x })).toEqual([]);
    });

    it("does not take an inherited name for a current event", () => {
      expect(breakingChanges({ toString: x }, {})).toEqual([
        { event: "toString", path: "", change: "event-removed" },
      ]);
    });

    it("reports the changes of every event and property", () => {
      const result = breakingChanges(
        { "a.b": object({ x: text, y: text }), "a.c": x, "a.d": x },
        { "a.b": object({}), "a.d": object({ x: text }) },
      );
      expect(result).toHaveLength(4);
      expect(result).toEqual(
        expect.arrayContaining([
          { event: "a.b", path: "x", change: "property-removed" },
          { event: "a.b", path: "y", change: "property-removed" },
          { event: "a.c", path: "", change: "event-removed" },
          { event: "a.d", path: "x", change: "became-optional" },
        ]),
      );
    });
  });

  it("accepts a deprecation marker on a property and on an event", () => {
    expect(
      changes(x, {
        ...object({ x: { type: "string", deprecated: true } }, ["x"]),
        deprecated: true,
      }),
    ).toEqual([]);
  });

  it("compares the schemas Zod generates", () => {
    expect(
      breakingChanges(
        published(z.object({ role: z.enum(["owner", "member"]) })),
        published(z.object({ role: z.enum(["owner", "member"]).nullable() })),
      ),
    ).toEqual([{ event: "a.b", path: "role", change: "became-nullable" }]);
  });

  const { schema: schemas, object: objectSchemas } = fc.letrec((tie) => ({
    schema: fc.oneof(
      { maxDepth: 3 },
      fc.constantFrom(
        { type: "string" },
        { type: ["string", "null"] },
        { type: "string", enum: ["a", "b"] },
        { type: "string", const: "a" },
        { type: "integer", minimum: 0 },
      ),
      fc.record({ type: fc.constant("array"), items: tie("schema") }),
      fc.record({
        anyOf: fc.tuple(tie("schema"), fc.constant({ type: "null" })),
      }),
      fc.record({ anyOf: fc.tuple(tie("object"), tie("object")) }),
      tie("object"),
    ),
    object: fc
      .dictionary(fc.string(), tie("schema"), { maxKeys: 4 })
      .chain((properties) =>
        fc.record({
          type: fc.constant("object"),
          properties: fc.constant(properties),
          required: fc.subarray(Object.keys(properties)),
        }),
      ),
  }));

  test.prop([objectSchemas, fc.string(), schemas])(
    "accepts a new optional property on any object schema",
    (previous, name, added) => {
      fc.pre(!Object.hasOwn(previous.properties, name));
      expect(
        changes(previous, {
          ...previous,
          properties: { ...previous.properties, [name]: added },
        }),
      ).toEqual([]);
    },
  );

  test.prop([fc.dictionary(fc.string(), schemas)])(
    "finds nothing between a snapshot and itself",
    (snapshot) => {
      expect(breakingChanges(snapshot, structuredClone(snapshot))).toEqual([]);
    },
  );

  test.prop([fc.dictionary(fc.string(), fc.jsonValue())])(
    "finds nothing between any JSON and itself",
    (snapshot) => {
      expect(breakingChanges(snapshot, structuredClone(snapshot))).toEqual([]);
    },
  );
});

describe("breakingChanges between payloads declared with Zod", () => {
  describe("records and catchalls", () => {
    const record = (value: z.ZodType) => z.record(z.string(), value);
    const open = (value: z.ZodType) =>
      z.object({ id: z.string() }).catchall(value);

    it.each([
      ["a record", "x.*", record(z.string()), record(z.number())],
      ["a catchall", "x.*", open(z.string()), open(z.number())],
      [
        "a record of records",
        "x.*.*",
        record(record(z.string())),
        record(record(z.number())),
      ],
      [
        "a record of arrays",
        "x.*[]",
        record(z.array(z.string())),
        record(z.array(z.number())),
      ],
      [
        "an array of records",
        "x[].*",
        z.array(record(z.string())),
        z.array(record(z.number())),
      ],
      [
        "a nullable record",
        "x.*",
        record(z.string()).nullable(),
        record(z.number()).nullable(),
      ],
    ])(
      "reports another value type of %s",
      (_label, path, previous, current) => {
        expect(valueChanges(previous, current)).toEqual([
          { event: "a.b", path, change: "type-changed" },
        ]);
      },
    );

    it("reports another value type of a catchall of the payload itself", () => {
      expect(payloadChanges(open(z.string()), open(z.number()))).toEqual([
        { event: "a.b", path: "*", change: "type-changed" },
      ]);
    });

    it("reports a value that became nullable", () => {
      expect(
        valueChanges(record(z.string()), record(z.string().nullable())),
      ).toEqual([{ event: "a.b", path: "x.*", change: "became-nullable" }]);
    });

    it("reports an enum value removed from the values", () => {
      expect(
        valueChanges(record(z.enum(["a", "b"])), record(z.enum(["a"]))),
      ).toEqual([{ event: "a.b", path: "x.*", change: "enum-value-removed" }]);
    });

    it("reports a property removed from the object values", () => {
      expect(
        valueChanges(
          record(z.object({ id: z.string(), email: z.string() })),
          record(z.object({ id: z.string() })),
        ),
      ).toEqual([
        {
          event: "a.b",
          path: "x.*.email",
          change: "property-removed",
        },
      ]);
    });

    it.each([
      ["record", record(z.string()), record(z.string())],
      ["catchall", open(z.string()), open(z.string())],
      [
        "record whose object values gain an optional property",
        record(z.object({ id: z.string() })),
        record(z.object({ id: z.string(), note: z.string().optional() })),
      ],
    ])("accepts an equal or grown %s", (_label, previous, current) => {
      expect(valueChanges(previous, current)).toEqual([]);
    });
  });

  describe("tuples", () => {
    it.each([
      ["the only item", "x[0]", z.tuple([z.string()]), z.tuple([z.number()])],
      [
        "the second item",
        "x[1]",
        z.tuple([z.string(), z.string()]),
        z.tuple([z.string(), z.number()]),
      ],
      [
        "the rest items",
        "x[]",
        z.tuple([z.string()], z.string()),
        z.tuple([z.string()], z.number()),
      ],
    ])("reports another type of %s", (_label, path, previous, current) => {
      expect(valueChanges(previous, current)).toEqual([
        { event: "a.b", path, change: "type-changed" },
      ]);
    });

    it("reports two items that swapped their types", () => {
      const reported = valueChanges(
        z.tuple([z.string(), z.number()]),
        z.tuple([z.number(), z.string()]),
      );
      expect(reported).toEqual([
        { event: "a.b", path: "x[0]", change: "type-changed" },
        { event: "a.b", path: "x[1]", change: "type-changed" },
      ]);
    });

    it("reports a property removed from an object item", () => {
      expect(
        valueChanges(
          z.tuple([z.object({ id: z.string(), email: z.string() })]),
          z.tuple([z.object({ id: z.string() })]),
        ),
      ).toEqual([
        {
          event: "a.b",
          path: "x[0].email",
          change: "property-removed",
        },
      ]);
    });

    it.each([
      ["longer", z.tuple([z.string()]), z.tuple([z.string(), z.string()])],
      ["shorter", z.tuple([z.string(), z.string()]), z.tuple([z.string()])],
    ])("reports a %s tuple", (_label, previous, current) => {
      expect(valueChanges(previous, current)).toEqual([
        { event: "a.b", path: "x", change: "type-changed" },
      ]);
    });

    it("accepts an equal tuple", () => {
      expect(
        valueChanges(
          z.tuple([z.string(), z.number()], z.boolean()),
          z.tuple([z.string(), z.number()], z.boolean()),
        ),
      ).toEqual([]);
    });
  });

  describe("named schemas", () => {
    const named = (id: string, schema: z.ZodType) => schema.meta({ id });
    const node = (id: string, value: z.ZodType, next?: () => z.ZodType) => {
      const schema: z.ZodType = z
        .object({
          v: value,
          get next(): z.ZodType {
            return (next?.() ?? schema).optional();
          },
        })
        .meta({ id });
      return schema;
    };

    it.each([
      [
        "a property",
        "x",
        named("Value", z.string()),
        named("Value", z.number()),
      ],
      [
        "the items of an array",
        "x[]",
        z.array(named("Value", z.string())),
        z.array(named("Value", z.number())),
      ],
      [
        "a nullable property",
        "x",
        named("Value", z.string()).nullable(),
        named("Value", z.number()).nullable(),
      ],
      [
        "another named schema",
        "x.inner",
        named("Outer", z.object({ inner: named("Value", z.string()) })),
        named("Outer", z.object({ inner: named("Value", z.number()) })),
      ],
    ])(
      "reports another type of the schema named by %s",
      (_label, path, previous, current) => {
        expect(valueChanges(previous, current)).toEqual([
          { event: "a.b", path, change: "type-changed" },
        ]);
      },
    );

    it("reports a change of a payload that is a named schema itself", () => {
      expect(
        payloadChanges(
          z.object({ v: z.string() }).meta({ id: "Payload" }),
          z.object({ v: z.number() }).meta({ id: "Payload" }),
        ),
      ).toEqual([{ event: "a.b", path: "v", change: "type-changed" }]);
    });

    it("reports a named schema that became nullable where it is used", () => {
      expect(
        valueChanges(
          named("Value", z.string()),
          named("Value", z.string()).nullable(),
        ),
      ).toEqual([{ event: "a.b", path: "x", change: "became-nullable" }]);
    });

    it("reports the one use that names another schema now", () => {
      const value = named("Value", z.string());
      const same = named("Value", z.string());
      expect(
        payloadChanges(
          z.object({ a: value, b: value }),
          z.object({ a: same, b: named("Other", z.number()) }),
        ),
      ).toEqual([{ event: "a.b", path: "b", change: "type-changed" }]);
    });

    it("accepts an equal named schema, also under another name", () => {
      expect(
        valueChanges(named("Value", z.string()), named("Value", z.string())),
      ).toEqual([]);
      expect(
        valueChanges(named("Value", z.string()), named("Text", z.string())),
      ).toEqual([]);
    });

    it("ends on an equal recursive schema without a change", () => {
      expect(
        valueChanges(node("Node", z.string()), node("Node", z.string())),
      ).toEqual([]);
    });

    it("ends on an equal payload that contains itself", () => {
      const payload = () => {
        const schema = z.object({
          v: z.string(),
          get children(): z.ZodType {
            return z.array(schema);
          },
        });
        return schema;
      };
      expect(payloadChanges(payload(), payload())).toEqual([]);
    });

    it("ends on two schemas that contain each other", () => {
      const pair = (value: z.ZodType) => {
        const left: z.ZodType = node("Left", z.string(), () => right);
        const right: z.ZodType = node("Right", value, () => left);
        return left;
      };
      expect(valueChanges(pair(z.string()), pair(z.string()))).toEqual([]);
      expect(valueChanges(pair(z.string()), pair(z.number()))).toContainEqual({
        event: "a.b",
        path: "x.next.v",
        change: "type-changed",
      });
    });

    it("reports another type inside a recursive schema", () => {
      expect(
        valueChanges(node("Node", z.string()), node("Node", z.number())),
      ).toContainEqual({ event: "a.b", path: "x.v", change: "type-changed" });
    });

    it("reports a recursive schema that goes on with another schema", () => {
      expect(
        valueChanges(
          node("Node", z.string()),
          node("Node", z.string(), () => node("Other", z.number())),
        ),
      ).toContainEqual({
        event: "a.b",
        path: "x.next.v",
        change: "type-changed",
      });
    });
  });

  describe("intersections", () => {
    const verdict = (previous: z.ZodType, current: z.ZodType): string[] => {
      try {
        return valueChanges(previous, current).map(describeBreakingChange);
      } catch (error) {
        return [String(error)];
      }
    };
    const record = (value: z.ZodType) => z.record(z.string(), value);

    it.each([
      [
        "the first member",
        record(z.string()).and(z.object({ a: z.string() })),
        record(z.number()).and(z.object({ a: z.string() })),
      ],
      [
        "the second member",
        record(z.string()).and(z.object({ a: z.string() })),
        record(z.string()).and(z.object({ a: z.number() })),
      ],
      [
        "a named member",
        z
          .object({ a: z.string() })
          .meta({ id: "A" })
          .and(z.object({ b: z.string() })),
        z
          .object({ a: z.number() })
          .meta({ id: "A" })
          .and(z.object({ b: z.string() })),
      ],
    ])(
      "never accept another type in %s, and name the event and the path",
      (_label, previous, current) => {
        const lines = verdict(previous, current);
        expect(lines).not.toEqual([]);
        expect(lines.join("\n")).toMatch(/\ba\.b\b.*\bx\b/);
      },
    );
  });

  describe("literals of several types", () => {
    it("accepts literals opened to any string and the same number", () => {
      expect(
        valueChanges(
          z.literal(["ready", 1]),
          z.union([z.string(), z.literal(1)]),
        ),
      ).toEqual([]);
    });

    it("reports the number that is gone when the text is opened to any string", () => {
      expect(
        valueChanges(
          z.literal(["ready", 1]),
          z.union([z.string(), z.literal(2)]),
        ),
      ).toEqual([{ event: "a.b", path: "x", change: "enum-value-removed" }]);
    });

    it("reports a text that is gone when the number is opened to any number", () => {
      expect(
        valueChanges(
          z.literal(["ready", "done", 1]),
          z.union([z.literal("ready"), z.number()]),
        ),
      ).toEqual([{ event: "a.b", path: "x", change: "enum-value-removed" }]);
    });

    it("reports a removed literal", () => {
      expect(valueChanges(z.literal(["a", "b"]), z.literal(["a"]))).toEqual([
        { event: "a.b", path: "x", change: "enum-value-removed" },
      ]);
    });
  });

  describe("requiredness of tuple items", () => {
    const required = z.tuple([z.string(), z.string()]);
    const optional = z.tuple([z.string(), z.string().optional()]);

    it("reports an item made optional", () => {
      expect(valueChanges(required, optional)).toEqual([
        { event: "a.b", path: "x[1]", change: "became-optional" },
      ]);
    });

    it("reports an item made required", () => {
      expect(valueChanges(optional, required)).toEqual([
        { event: "a.b", path: "x[1]", change: "became-required" },
      ]);
    });

    it("says that an item made optional was deprecated before", () => {
      expect(
        markedBreakingChanges(
          published(
            z.object({
              x: z.tuple([z.string(), z.string().meta({ deprecated: true })]),
            }),
          ),
          published(z.object({ x: optional })),
        ),
      ).toEqual([
        {
          event: "a.b",
          path: "x[1]",
          change: "became-optional",
          previouslyDeprecated: true,
        },
      ]);
    });
  });

  describe("records with listed or pattern keys", () => {
    const keyed = (...keys: [string, ...string[]]) =>
      z.record(z.enum(keys), z.string());

    it("reports another value type under every listed key", () => {
      expect(
        valueChanges(keyed("a", "b"), z.record(z.enum(["a", "b"]), z.number())),
      ).toEqual([
        { event: "a.b", path: "x.a", change: "type-changed" },
        { event: "a.b", path: "x.b", change: "type-changed" },
      ]);
    });

    it("reports a key that is no longer listed", () => {
      expect(valueChanges(keyed("a", "b"), keyed("a"))).toEqual([
        { event: "a.b", path: "x.b", change: "property-removed" },
      ]);
    });

    it("reports a listed key that a record of any key does not promise", () => {
      expect(
        valueChanges(keyed("a"), z.record(z.string(), z.string())),
      ).toEqual([{ event: "a.b", path: "x.a", change: "property-removed" }]);
    });

    it("compares the values under any key when only some keys are listed", () => {
      const partlyListed = (type: string) =>
        object({
          x: {
            type: "object",
            propertyNames: { anyOf: [{ const: "a" }, { type: "string" }] },
            additionalProperties: { type },
          },
        });
      expect(changes(partlyListed("string"), partlyListed("number"))).toEqual([
        { event: "a.b", path: "x.*", change: "type-changed" },
      ]);
    });

    it("reports another value type under a key pattern", () => {
      const pattern = z.string().regex(/^a/);
      expect(
        valueChanges(
          z.looseRecord(pattern, z.string()),
          z.looseRecord(pattern, z.number()),
        ),
      ).toEqual([{ event: "a.b", path: "x./^a/", change: "type-changed" }]);
    });
  });

  describe("schemas that allow nothing or anything", () => {
    it("reports items that were never there and can be anything now", () => {
      expect(valueChanges(z.array(z.never()), z.array(z.unknown()))).toEqual([
        { event: "a.b", path: "x[]", change: "type-changed" },
      ]);
    });

    it("accepts a closed object opened to other properties", () => {
      expect(
        valueChanges(z.object({}), z.object({}).catchall(z.string())),
      ).toEqual([]);
    });

    it("reports a loose object that is closed", () => {
      expect(valueChanges(z.looseObject({}), z.object({}))).toEqual([
        { event: "a.b", path: "x.*", change: "type-changed" },
      ]);
    });

    it("tells a schema that excludes one type from a schema that excludes all", () => {
      const listOf = (items: unknown) =>
        object({ x: { type: "array", items } });
      expect(
        changes(listOf({ not: { type: "string" } }), listOf({ not: {} })),
      ).toEqual([{ event: "a.b", path: "x[]", change: "type-changed" }]);
    });
  });

  describe("properties added next to a catchall", () => {
    it("reports an added property that the old catchall gave another type", () => {
      expect(
        valueChanges(
          z.object({}).catchall(z.string()),
          z.object({ e: z.number().optional() }).catchall(z.string()),
        ),
      ).toEqual([{ event: "a.b", path: "x.e", change: "type-changed" }]);
    });

    it("accepts an added property of the type of the old catchall", () => {
      expect(
        valueChanges(
          z.object({}).catchall(z.string()),
          z.object({ e: z.string().optional() }).catchall(z.string()),
        ),
      ).toEqual([]);
    });

    it("accepts any added property when one variant of the old catchall is any value", () => {
      const anything = z.union([z.unknown(), z.string()]);
      expect(
        valueChanges(
          z.object({}).catchall(anything),
          z.object({ e: z.number().optional() }).catchall(anything),
        ),
      ).toEqual([]);
    });
  });

  describe("references", () => {
    it.each(["a/b", "a~b"])("finds the schema named %s", (id) => {
      expect(
        valueChanges(z.string().meta({ id }), z.number().meta({ id })),
      ).toEqual([{ event: "a.b", path: "x", change: "type-changed" }]);
    });

    it("reports a changed named schema at every place that uses it", () => {
      const before = z.string().meta({ id: "V" });
      const after = z.number().meta({ id: "V" });
      expect(
        payloadChanges(
          z.object({ x: before, y: before }),
          z.object({ x: after, y: after }),
        ),
      ).toEqual([
        { event: "a.b", path: "x", change: "type-changed" },
        { event: "a.b", path: "y", change: "type-changed" },
      ]);
    });

    it("compares the next schema of a chain although the current one repeats", () => {
      const before = z
        .object({
          v: z.string(),
          get next(): z.ZodType {
            return other.optional();
          },
        })
        .meta({ id: "Node" });
      const other: z.ZodType = z
        .object({
          v: z.number(),
          get next(): z.ZodType {
            return other.optional();
          },
        })
        .meta({ id: "Other" });
      const after: z.ZodType = z
        .object({
          v: z.string(),
          get next(): z.ZodType {
            return after.optional();
          },
        })
        .meta({ id: "Node" });
      expect(valueChanges(before, after)).toContainEqual({
        event: "a.b",
        path: "x.next.v",
        change: "type-changed",
      });
    });

    it("reports a payload that contained itself and contains another schema now", () => {
      const before = z.object({
        v: z.string(),
        get children(): z.ZodType {
          return z.array(before);
        },
      });
      const child: z.ZodType = z
        .object({
          v: z.number(),
          get children(): z.ZodType {
            return z.array(child);
          },
        })
        .meta({ id: "Child" });
      expect(
        payloadChanges(
          before,
          z.object({ v: z.string(), children: z.array(child) }),
        ),
      ).toEqual([
        { event: "a.b", path: "children[].v", change: "type-changed" },
      ]);
    });

    it("does not take the deprecation of the event for one of a property that contains the payload", () => {
      const v = { type: "string" };
      expect(
        markedBreakingChanges(
          {
            "a.b": {
              type: "object",
              deprecated: true,
              properties: { v, child: { $ref: "#" } },
            },
          },
          { "a.b": { type: "object", deprecated: true, properties: { v } } },
        ),
      ).toEqual([
        {
          event: "a.b",
          path: "child",
          change: "property-removed",
          previouslyDeprecated: false,
        },
      ]);
    });

    it("ends on a union that contains itself", () => {
      const nested = () => {
        const schema: z.ZodType = z
          .union([z.string(), z.lazy(() => schema)])
          .meta({ id: "T" });
        return schema;
      };
      expect(valueChanges(nested(), nested())).toEqual([]);
      expect(valueChanges(nested(), z.string())).toEqual([]);
    });

    it("ends on a definition that refers to itself", () => {
      const endless = {
        ...object({ x: { $ref: "#/$defs/A" } }),
        $defs: { A: { $ref: "#/$defs/A" } },
      };
      expect(changes(endless, structuredClone(endless))).toEqual([]);
    });
  });

  describe("types, values and members written in several ways", () => {
    const value = (schema: unknown) => object({ x: schema }, ["x"]);

    it("accepts a text with one pattern less", () => {
      expect(
        valueChanges(z.string().regex(/a/).regex(/b/), z.string().regex(/a/)),
      ).toEqual([]);
    });

    it("reports an intersection that gains a member", () => {
      const before = z
        .record(z.string(), z.string())
        .and(z.object({ a: z.string() }));
      expect(
        valueChanges(before, before.and(z.record(z.string(), z.unknown()))),
      ).toEqual([{ event: "a.b", path: "x", change: "type-changed" }]);
    });

    it("reports only that a tuple became nullable", () => {
      const tuple = (type: unknown) =>
        value({ type, prefixItems: [{ type: "string" }], items: false });
      expect(changes(tuple("array"), tuple(["array", "null"]))).toEqual([
        { event: "a.b", path: "x", change: "became-nullable" },
      ]);
    });

    it("accepts an enum that is never null any more", () => {
      expect(
        changes(
          value({ type: ["string", "null"], enum: ["a", null] }),
          value({ type: "string", enum: ["a"] }),
        ),
      ).toEqual([]);
    });

    it("reports a value removed from an enum of integers", () => {
      expect(
        changes(
          value({ type: "integer", enum: [1, 2] }),
          value({ type: "integer", enum: [1] }),
        ),
      ).toEqual([{ event: "a.b", path: "x", change: "enum-value-removed" }]);
    });
  });

  type Shape =
    | { kind: "leaf" }
    | {
        kind:
          "array" | "record" | "catchall" | "nullable" | "named" | "recursive";
        inner: Shape;
      }
    | { kind: "object" | "tuple"; items: Shape[] };

  const { shape: shapes } = fc.letrec<{ shape: Shape }>((tie) => ({
    shape: fc.oneof(
      { maxDepth: 4 },
      fc.constant<Shape>({ kind: "leaf" }),
      fc.record({
        kind: fc.constantFrom(
          "array",
          "record",
          "catchall",
          "nullable",
          "named",
          "recursive",
        ),
        inner: tie("shape"),
      }),
      fc.record({
        kind: fc.constantFrom("object", "tuple"),
        items: fc.array(tie("shape"), { minLength: 1, maxLength: 3 }),
      }),
    ),
  }));

  const leavesOf = (shape: Shape): number => {
    if (shape.kind === "leaf") {
      return 1;
    }
    return "items" in shape
      ? shape.items.reduce((sum, item) => sum + leavesOf(item), 0)
      : leavesOf(shape.inner);
  };

  const declare = (root: Shape, numberLeaf?: number): z.ZodType => {
    let leaves = 0;
    let names = 0;
    const build = (shape: Shape): z.ZodType => {
      switch (shape.kind) {
        case "leaf":
          return leaves++ === numberLeaf ? z.number() : z.string();
        case "array":
          return z.array(build(shape.inner));
        case "record":
          return z.record(z.string(), build(shape.inner));
        case "catchall":
          return z.object({}).catchall(build(shape.inner));
        case "nullable":
          return build(shape.inner).nullable();
        case "named":
          return build(shape.inner).meta({ id: `Named${names++}` });
        case "recursive": {
          const inner = build(shape.inner);
          const schema: z.ZodType = z
            .object({
              inner,
              get next(): z.ZodType {
                return schema.optional();
              },
            })
            .meta({ id: `Recursive${names++}` });
          return schema;
        }
        case "object":
          return z.object(
            Object.fromEntries(
              shape.items.map((item, index) => [`p${index}`, build(item)]),
            ),
          );
        case "tuple": {
          const [first, ...rest] = shape.items.map(build);
          return z.tuple([first, ...rest]);
        }
      }
    };
    return build(root);
  };

  test.prop([shapes])("finds nothing between equal declarations", (shape) => {
    expect(valueChanges(declare(shape), declare(shape))).toEqual([]);
  });

  test.prop([
    shapes.chain((shape) =>
      fc.tuple(
        fc.constant(shape),
        fc.integer({ min: 0, max: leavesOf(shape) - 1 }),
      ),
    ),
  ])("reports another type of any one leaf", ([shape, leaf]) => {
    expect(valueChanges(declare(shape), declare(shape, leaf))).toContainEqual(
      underX("type-changed"),
    );
  });
});
