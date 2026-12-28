import { describe, expect, it } from "vitest";
import { SCAFFOLD_KINDS } from "../kinds/index.js";

const KIND_NAMES = [
  "feature",
  "model",
  "query",
  "command",
  "page",
  "mcp-tool",
  "workflow",
];

describe("SCAFFOLD_KINDS", () => {
  it("offers the workflow kind", () => {
    expect(SCAFFOLD_KINDS).toContainEqual(
      expect.objectContaining({
        name: "workflow",
        usage: "workflow <feature> <name> [--model <Name>]",
        positionals: ["feature", "name"],
      }),
    );
  });

  it("holds only kind objects with a known name, usage, positionals and a plan", () => {
    for (const kind of SCAFFOLD_KINDS) {
      expect(typeof kind).toBe("object");
      expect(KIND_NAMES).toContain(kind.name);
      expect(typeof kind.usage).toBe("string");
      expect(Array.isArray(kind.positionals)).toBe(true);
      expect(typeof kind.plan).toBe("function");
    }
  });

  it("registers each kind name once", () => {
    const names = SCAFFOLD_KINDS.map((kind) => kind.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
