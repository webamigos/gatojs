// @vitest-environment node
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ExtensionPoint } from "@/extension-points.generated";
import type { EventMap } from "../define-events";
import {
  breakingChanges,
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
    const of = (schema: EventMap[string]) =>
      webhookSchemaSnapshot({
        catalog: { events: [webhook("a.b")] },
        core: { "a.b": schema },
        events: [],
      });
    expect(
      breakingChanges(
        of(z.object({ role: z.enum(["owner", "member"]) })),
        of(z.object({ role: z.enum(["owner", "member"]).nullable() })),
      ),
    ).toEqual([{ event: "a.b", path: "role", change: "became-nullable" }]);
  });

  const { schema: schemas } = fc.letrec((tie) => ({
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
      fc
        .dictionary(fc.string(), tie("schema"), { maxKeys: 4 })
        .chain((properties) =>
          fc.record({
            type: fc.constant("object"),
            properties: fc.constant(properties),
            required: fc.subarray(Object.keys(properties)),
          }),
        ),
    ),
  }));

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
