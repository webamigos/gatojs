import { test } from "@fast-check/vitest";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEVTOOLS_KINDS, isCoreKind, isTruncatedData } from "../kinds";

describe("DEVTOOLS_KINDS", () => {
  it("lists the ten core kinds in contract order", () => {
    expect([...DEVTOOLS_KINDS]).toEqual([
      "command",
      "event",
      "context",
      "permission",
      "query",
      "tenant-scope",
      "request",
      "log",
      "slot",
      "override",
    ]);
  });
});

describe("isCoreKind", () => {
  it.each([
    "command",
    "event",
    "context",
    "permission",
    "query",
    "tenant-scope",
    "request",
    "log",
    "slot",
    "override",
  ])("accepts the core kind %s", (kind) => {
    expect(isCoreKind(kind)).toBe(true);
  });

  it.each([
    "jobs.enqueue",
    "nope",
    "",
    "Command",
    "command ",
    "tenant_scope",
    "commands",
    "command.x",
    "devtools.command",
  ])("rejects %j", (kind) => {
    expect(isCoreKind(kind)).toBe(false);
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/)])(
    "rejects every module kind of the form <moduleKey>.<name>",
    (kind) => {
      expect(isCoreKind(kind)).toBe(false);
    },
  );

  test.prop([
    fc
      .string()
      .filter(
        (kind) =>
          ![
            "command",
            "event",
            "context",
            "permission",
            "query",
            "tenant-scope",
            "request",
            "log",
            "slot",
            "override",
          ].includes(kind),
      ),
  ])("rejects every string that is not one of the ten kinds", (kind) => {
    expect(isCoreKind(kind)).toBe(false);
  });
});

describe("isTruncatedData", () => {
  it("accepts the shape the collector stores for an oversized entry", () => {
    expect(
      isTruncatedData({ truncated: true, bytes: 40_000, preview: "{" }),
    ).toBe(true);
  });

  it("accepts an empty preview and zero bytes", () => {
    expect(isTruncatedData({ truncated: true, bytes: 0, preview: "" })).toBe(
      true,
    );
  });

  it.each([
    ["the old marker string", "[TRUNCATED]"],
    ["null", null],
    ["undefined", undefined],
    ["a number", 40_000],
    ["an array", [true, 40_000, "{"]],
    ["an empty object", {}],
    ["truncated false", { truncated: false, bytes: 1, preview: "x" }],
    ["truncated as a string", { truncated: "true", bytes: 1, preview: "x" }],
    ["missing bytes", { truncated: true, preview: "x" }],
    ["bytes as a string", { truncated: true, bytes: "1", preview: "x" }],
    ["missing preview", { truncated: true, bytes: 1 }],
    ["preview as a number", { truncated: true, bytes: 1, preview: 5 }],
    ["a regular command entry", { key: "users.create", success: true }],
  ])("rejects %s", (_name, value) => {
    expect(isTruncatedData(value)).toBe(false);
  });

  test.prop([
    fc.record({
      truncated: fc.constant(true),
      bytes: fc.nat(),
      preview: fc.string(),
    }),
  ])(
    "accepts every object with truncated true, numeric bytes and a string preview",
    (value) => {
      expect(isTruncatedData(value)).toBe(true);
    },
  );

  test.prop([
    fc.oneof(
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.array(fc.anything()),
    ),
  ])("rejects every value that is not an object", (value) => {
    expect(isTruncatedData(value)).toBe(false);
  });
});
