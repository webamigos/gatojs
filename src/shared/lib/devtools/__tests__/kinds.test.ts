import { test } from "@fast-check/vitest";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEVTOOLS_KINDS, isCoreKind } from "../kinds";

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
