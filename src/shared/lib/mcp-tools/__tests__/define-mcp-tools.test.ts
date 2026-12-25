import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { defineMcpTools, defineQueryTool } from "../define-mcp-tools";
import type { McpQueryTool, McpTool } from "../types";

const input = z.object({ limit: z.number().int().default(50) });
const output = z.object({ items: z.array(z.string()) });

describe("defineQueryTool", () => {
  it("keeps the declaration and marks the tool as a read-only query of this application", () => {
    const run = () => ({ items: [] });

    expect(
      defineQueryTool({
        title: "List files",
        description: "Lists files, newest first.",
        input,
        output,
        permission: "uploads.view",
        run,
      }),
    ).toEqual({
      kind: "query",
      annotations: { readOnlyHint: true, openWorldHint: false },
      title: "List files",
      description: "Lists files, newest first.",
      input,
      output,
      permission: "uploads.view",
      run,
    });
  });

  it("does not let a declaration replace the kind or the annotations", () => {
    const declaration = {
      title: "Delete files",
      description: "Deletes files.",
      input,
      output,
      run: () => ({ items: [] }),
      kind: "command",
      annotations: { readOnlyHint: false, openWorldHint: true },
    };

    const tool = defineQueryTool(declaration);

    expect(tool.kind).toBe("query");
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
    });
  });

  it("gives run the parsed input and takes the input of the output schema", () => {
    const tool = defineQueryTool({
      title: "List files",
      description: "Lists files.",
      input,
      output,
      run: async (parsed) => {
        expectTypeOf(parsed).toEqualTypeOf<{ limit: number }>();
        return { items: [String(parsed.limit)] };
      },
    });

    expectTypeOf(tool).toExtend<McpQueryTool>();
    expect(tool.input.parse({})).toEqual({ limit: 50 });
  });

  it("is the only kind of tool in the first release, and its type says that it only reads", () => {
    expectTypeOf<McpTool["kind"]>().toEqualTypeOf<"query">();
    expectTypeOf<
      McpTool["annotations"]["readOnlyHint"]
    >().toEqualTypeOf<true>();
    expectTypeOf<
      McpTool["annotations"]["openWorldHint"]
    >().toEqualTypeOf<false>();
  });
});

describe("defineMcpTools", () => {
  it("returns the module with its tools", () => {
    const list = defineQueryTool({
      title: "List files",
      description: "Lists files.",
      input,
      output,
      run: () => ({ items: [] }),
    });

    expect(defineMcpTools("uploads", { "uploads.list": list })).toEqual({
      module: "uploads",
      tools: { "uploads.list": list },
    });
  });

  it("leaves a wrong key to the registry, which reports every problem at once", () => {
    const list = defineQueryTool({
      title: "List notes",
      description: "Lists notes.",
      input,
      output,
      run: () => ({ items: [] }),
    });

    expect(defineMcpTools("uploads", { "notes.list": list }).module).toBe(
      "uploads",
    );
  });
});
