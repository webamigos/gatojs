// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import {
  acceptsInput,
  generatedTool,
  outputSchemaOf,
} from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import extensionPoints from "../extension-points.json";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import uploadsModule from "../module";

const TOOL = "uploads.list";

type Catalog = Record<
  string,
  Record<string, { stability: string; description: string }> | undefined
>;

const catalog = extensionPoints as unknown as Catalog;

describe("the tool uploads.list", () => {
  it("needs no permission beyond access to the module", () => {
    expect(generatedTool(TOOL).permission).toBe(undefined);
  });

  it("has a title and a description for the AI app", () => {
    const { title, description } = generatedTool(TOOL);

    expect(title).toMatch(/\S/);
    expect(description).toMatch(/\S/);
  });

  it("tells the AI app that without the permission it lists only the own files", () => {
    expect(generatedTool(TOOL).description).toContain(
      "Without the permission to see all files it lists only your own files.",
    );
  });

  it("asks for the first 50 when nothing is said", () => {
    expect(generatedTool(TOOL).input.parse({})).toEqual({
      limit: 50,
      offset: 0,
    });
  });

  it.each([{ limit: 1 }, { limit: 100 }, { offset: 0 }, { offset: 10_000 }])(
    "accepts %j",
    (input) => {
      expect(acceptsInput(TOOL, input)).toBe(true);
    },
  );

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
  ])("refuses %j", (input) => {
    expect(acceptsInput(TOOL, input)).toBe(false);
  });

  it("promises a page of items with only these fields", () => {
    const { properties } = outputSchemaOf(TOOL);

    expect(Object.keys(properties).sort()).toEqual(["hasMore", "items"]);
    expect(Object.keys(properties.items.items.properties).sort()).toEqual([
      "createdAt",
      "id",
      "name",
      "purpose",
      "size",
      "type",
      "uploadedBy",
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

describe("the permission uploads.view-all", () => {
  const { permissions }: ModuleDef = uploadsModule;

  it("is by default for owners and admins, and not for members", () => {
    expect(permissions?.["uploads.view-all"]?.defaultRoles).toEqual([
      "owner",
      "admin",
    ]);
  });

  it.each([
    ["en", en, "See all files"],
    ["pl", pl, "Widok wszystkich plików"],
  ])("has a label in %s", (_locale, messages, label) => {
    const texts: Record<string, unknown> = messages;

    expect(texts[permissions?.["uploads.view-all"]?.labelKey ?? ""]).toBe(
      label,
    );
  });

  it("is in the catalog of extension points", () => {
    expect(catalog.permissions?.["uploads.view-all"]).toEqual({
      stability: expect.stringMatching(/^(stable|experimental)$/),
      description: expect.stringMatching(/\S/),
    });
  });
});
