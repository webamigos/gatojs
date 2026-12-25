// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import type { ModuleDef } from "@/shared/lib/modules/define-module";
import {
  acceptsInput,
  generatedTool,
  outputSchemaOf,
} from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import extensionPoints from "../extension-points.json";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import organizationsModule from "../module";

const TOOL = "organizations.list-members";

type Catalog = Record<
  string,
  Record<string, { stability: string; description: string }> | undefined
>;

const catalog = extensionPoints as unknown as Catalog;

describe("the tool organizations.list-members", () => {
  it("needs the permission organizations.view-members", () => {
    expect(generatedTool(TOOL).permission).toBe("organizations.view-members");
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
      "id",
      "name",
      "role",
      "suspended",
    ]);
  });

  it("is in the catalog of extension points", () => {
    expect(catalog.mcpTools?.[TOOL]).toEqual({
      stability: expect.stringMatching(/^(stable|experimental)$/),
      description: expect.stringMatching(/\S/),
    });
  });
});

describe("the permission organizations.view-members", () => {
  it("is declared by the module for owner and admin", () => {
    const declared: ModuleDef["permissions"] = organizationsModule.permissions;

    expect(declared?.["organizations.view-members"]).toEqual({
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-view-members",
    });
  });

  it("has a label in en and pl", () => {
    expect(en).toHaveProperty(
      ["permission-view-members"],
      expect.stringMatching(/\S/),
    );
    expect(pl).toHaveProperty(
      ["permission-view-members"],
      expect.stringMatching(/\S/),
    );
  });

  it("is in the catalog of extension points", () => {
    expect(catalog.permissions?.["organizations.view-members"]).toEqual({
      stability: expect.stringMatching(/^(stable|experimental)$/),
      description: expect.stringMatching(/\S/),
    });
  });
});
