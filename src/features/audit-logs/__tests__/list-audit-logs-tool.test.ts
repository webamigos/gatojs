// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import {
  acceptsInput,
  generatedTool,
  outputSchemaOf,
} from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import extensionPoints from "../extension-points.json";

const TOOL = "audit-logs.list";

type Catalog = Record<
  string,
  Record<string, { stability: string; description: string }> | undefined
>;

const catalog = extensionPoints as unknown as Catalog;

describe("the tool audit-logs.list", () => {
  it("needs no permission beyond access to the module", () => {
    expect(generatedTool(TOOL).permission).toBe(undefined);
  });

  it("has a title and a description for the AI app", () => {
    const { title, description } = generatedTool(TOOL);

    expect(title).toMatch(/\S/);
    expect(description).toMatch(/\S/);
  });

  it("asks for the first 50 when nothing is said", () => {
    expect(generatedTool(TOOL).input.parse({})).toEqual({
      limit: 50,
      offset: 0,
    });
  });

  it.each([
    { limit: 1 },
    { limit: 100 },
    { offset: 0 },
    { offset: 10_000 },
    { action: "member.invited" },
    { from: "2026-12-01" },
    { to: "2028-02-29" },
    { from: "2026-12-01", to: "2026-12-01" },
    { from: "2026-11-30", to: "2026-12-01" },
  ])("accepts %j", (input) => {
    expect(acceptsInput(TOOL, input)).toBe(true);
  });

  it.each([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "10" },
    { limit: null },
    { offset: -1 },
    { offset: 10_001 },
    { offset: 0.5 },
    { offset: "0" },
    { action: 1 },
    { action: "member\u0000" },
    { from: "2026-02-30" },
    { to: "2026-02-29" },
    { from: "2026-13-01" },
    { from: "2026-12-1" },
    { from: "" },
    { from: "2026-12-01T00:00:00Z" },
    { from: "2026-12-02", to: "2026-12-01" },
  ])("refuses %j", (input) => {
    expect(acceptsInput(TOOL, input)).toBe(false);
  });

  it("promises a page of items with only these fields", () => {
    const { properties } = outputSchemaOf(TOOL);

    expect(Object.keys(properties).sort()).toEqual(["hasMore", "items"]);
    expect(Object.keys(properties.items.items.properties).sort()).toEqual([
      "action",
      "actor",
      "createdAt",
      "entityId",
      "entityType",
      "id",
    ]);
  });

  it("promises a date as an ISO 8601 text", () => {
    const { properties } = outputSchemaOf(TOOL);

    expect(properties.items.items.properties.createdAt).toMatchObject({
      type: "string",
      format: "date-time",
    });
  });

  it("is in the catalog of extension points", () => {
    expect(catalog.mcpTools?.[TOOL]).toEqual({
      stability: expect.stringMatching(/^(stable|experimental)$/),
      description: expect.stringMatching(/\S/),
    });
  });
});
