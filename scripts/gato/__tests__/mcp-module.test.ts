// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Json = Record<string, unknown>;

function readJson(relativePath: string): Json {
  const file = path.join(repoRoot, relativePath);
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Json)
    : {};
}

const manifest = () => readJson("gato/modules/mcp.json");

describe("the mcp manifest", () => {
  it("names the module, is at 0.1.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "mcp",
      version: "0.1.0",
      requires: [],
      requiresCore: expect.stringMatching(/^>=\d+\.\d+\.\d+$/),
    });
  });

  it("owns its schema and its feature directory", () => {
    expect(manifest().files).toEqual(
      expect.arrayContaining([
        "prisma/schema/mcp.prisma",
        "src/features/mcp/**",
      ]),
    );
  });

  it("brings the two OAuth packages in one exact version, and no metadata documents package", () => {
    const { dependencies } = manifest() as {
      dependencies?: Record<string, string>;
    };

    expect(dependencies).toMatchObject({
      "@better-auth/mcp": "1.7.31",
      "@better-auth/oauth-provider": "1.7.31",
    });
    expect(dependencies).not.toHaveProperty("@better-auth/cimd");
  });

  it("has the version of the better-auth that is installed", () => {
    const installed = [
      "better-auth",
      "@better-auth/mcp",
      "@better-auth/oauth-provider",
    ].map((name) => readJson(`node_modules/${name}/package.json`).version);

    expect(new Set(installed).size).toBe(1);
  });

  it("documents both variables as optional", () => {
    expect(manifest().env).toEqual([
      expect.objectContaining({ name: "MCP_ALLOWED_ORIGINS", required: false }),
      expect.objectContaining({
        name: "MCP_RATE_LIMIT_PER_MINUTE",
        example: "120",
        required: false,
      }),
    ]);
  });

  it("adds the back-relations of its tables to User, and of its own two to Organization", () => {
    const relations = (manifest().schemaRelations ?? []) as {
      model: string;
      field: string;
    }[];

    const typesOn = (owner: string) =>
      relations
        .filter(({ model }) => model === owner)
        .map(({ field }) => field.split(" ")[1])
        .sort();

    expect(relations).toHaveLength(8);
    expect(typesOn("Organization")).toEqual([
      "McpConnectSelection[]",
      "McpGrantActivity[]",
    ]);
    expect(typesOn("User")).toEqual([
      "McpConnectSelection[]",
      "McpGrantActivity[]",
      "OauthAccessToken[]",
      "OauthClient[]",
      "OauthConsent[]",
      "OauthRefreshToken[]",
    ]);
  });

  it("is recorded in .gato/state.json at 0.1.0", () => {
    const { modules } = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: { version: string } }>;
    };

    expect(modules.mcp?.manifest.version).toBe("0.1.0");
  });

  it("stays out of the core manifest", () => {
    expect(
      readFileSync(path.join(repoRoot, "gato/modules/core.json"), "utf8"),
    ).not.toMatch(/@better-auth\/(mcp|oauth-provider)/);
  });
});

describe("the pages of the mcp module", () => {
  it("ship with the module, so a project without it has none", () => {
    const pages = "src/app/[locale]/(auth)/oauth/**";
    const { modules } = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: { files: string[] } }>;
    };

    expect(manifest().files).toContain(pages);
    expect(modules.mcp?.manifest.files).toContain(pages);
  });

  it("are the picker, the consent and the error of a connection", () => {
    const directory = path.join(repoRoot, "src/app/[locale]/(auth)/oauth");

    expect(existsSync(directory) ? readdirSync(directory).sort() : []).toEqual([
      "consent",
      "error",
      "organization",
    ]);
  });
});

describe("the discovery routes of the mcp module", () => {
  const ROUTES = [
    "src/app/.well-known/oauth-authorization-server/**",
    "src/app/.well-known/oauth-protected-resource/**",
  ];

  it("ship with the module, so a project without it has none", () => {
    const { modules } = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: { files: string[] } }>;
    };

    expect(manifest().files).toEqual(expect.arrayContaining(ROUTES));
    expect(modules.mcp?.manifest.files).toEqual(expect.arrayContaining(ROUTES));
  });

  it("belong to no other module", () => {
    const owners = readdirSync(path.join(repoRoot, "gato/modules")).filter(
      (file) =>
        readFileSync(
          path.join(repoRoot, "gato/modules", file),
          "utf8",
        ).includes(".well-known"),
    );

    expect(owners).toEqual(["mcp.json"]);
  });

  it("are the only two, without one for OpenID", () => {
    const directory = path.join(repoRoot, "src/app/.well-known");

    expect(existsSync(directory) ? readdirSync(directory).sort() : []).toEqual([
      "oauth-authorization-server",
      "oauth-protected-resource",
    ]);
  });
});
