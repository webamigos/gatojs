// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkClientBundles } from "../../../scripts/lib/architecture/client-imports";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";
import {
  resolvedPath,
  specifiersOf,
} from "../../../scripts/lib/architecture/import-specifiers";
import { findWorkerGraphViolations } from "../../../scripts/lib/architecture/worker-graph";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const GENERATED_FILE = "src/mcp-tools.generated.ts";
const ROUTE = "src/app/api/mcp/route.ts";
const LIBRARY = "src/shared/lib/mcp-tools/";
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const TOOL_FILE = /^src\/features\/[^/]+\/mcp-tools$/;
const MCP_RUNTIME = /^src\/(features\/mcp|app\/api\/mcp)\//;

function importsOf(root: string, directory: string) {
  return listFiles(
    root,
    directory,
    (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file),
  ).flatMap((file) =>
    specifiersOf(file, readRepoFile(root, file)).map((specifier) => ({
      file,
      specifier,
      target: resolvedPath(file, specifier),
    })),
  );
}

function findUnexpectedToolImports(root: string): string[] {
  return importsOf(root, "src")
    .filter(
      ({ file, target }) =>
        (target === "src/mcp-tools.generated" && file !== ROUTE) ||
        (target !== null && TOOL_FILE.test(target) && file !== GENERATED_FILE),
    )
    .map(({ file, specifier }) => `${file} imports ${specifier}`);
}

function findSdkImports(root: string): string[] {
  return importsOf(root, "src")
    .filter(
      ({ file, specifier }) =>
        specifier.startsWith("@modelcontextprotocol/") &&
        !MCP_RUNTIME.test(file),
    )
    .map(({ file, specifier }) => `${file} imports ${specifier}`);
}

function findFeatureImportsOfTheLibrary(root: string): string[] {
  return importsOf(root, LIBRARY)
    .filter(({ target }) => target?.startsWith("src/features/") === true)
    .map(({ file, specifier }) => `${file} imports ${specifier}`);
}

let root: string;

function write(relative: string, content: string) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-tools-graph-"));
  write(GENERATED_FILE, "export const moduleMcpTools = [];\n");
  write("src/features/x/mcp-tools.ts", "export const mcpTools = {};\n");
  write(`${LIBRARY}registry.ts`, "export const mcpToolRegistry = 1;\n");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the worker graph check", () => {
  it.each([
    ["@/mcp-tools.generated", "src/features/x/jobs.ts"],
    ["../../mcp-tools.generated", "src/features/x/jobs.ts"],
    ["./mcp-tools", "src/features/x/subscribers.ts"],
    ["@/features/x/mcp-tools", "src/features/y/command-hooks.ts"],
    ["@/shared/lib/mcp-tools/registry", "src/features/x/module.ts"],
  ])("refuses %s in %s", (specifier, file) => {
    write(file, `import { a } from "${specifier}";\nexport const b = a;\n`);

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0].startsWith(`${file} reaches `)).toBe(true);
    expect(violations[0]).toContain("mcp-tools");
  });

  it("refuses the generated list in the server registry, also behind a helper", () => {
    write(
      "src/server-registry.generated.ts",
      'export { list } from "@/shared/lib/list";\n',
    );
    write(
      "src/shared/lib/list.ts",
      'export { moduleMcpTools as list } from "@/mcp-tools.generated";\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("mcp-tools.generated");
    expect(violations[0]).toContain("src/shared/lib/list.ts");
  });

  it("allows a type import and a file whose name only contains mcp-tools", () => {
    write(
      "src/features/x/jobs.ts",
      'import type { a } from "./mcp-tools";\nimport { b } from "./mcp-tools-count";\nexport const c: typeof a = b;\n',
    );
    write("src/features/x/mcp-tools-count.ts", "export const b = 1;\n");

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });
});

describe("the client bundle check", () => {
  const CLIENT_FILE = "src/features/x/components/a.tsx";

  it.each([
    "@/mcp-tools.generated",
    "../../../mcp-tools.generated",
    "@/features/x/mcp-tools",
    "../mcp-tools",
    "@/shared/lib/mcp-tools/registry",
  ])("refuses %s in a client file", (specifier) => {
    write(
      CLIENT_FILE,
      `"use client";\nimport { a } from "${specifier}";\nexport const b = a;\n`,
    );

    expect(checkClientBundles(root)).toEqual([`${CLIENT_FILE}: ${specifier}`]);
  });

  it("refuses the tools in the project config, which every page loads", () => {
    write(
      "src/gato.config.ts",
      'import { mcpTools } from "@/features/x/mcp-tools";\nexport default { mcpTools };\n',
    );

    expect(checkClientBundles(root)).toEqual([
      "src/gato.config.ts: @/features/x/mcp-tools",
    ]);
  });

  it("allows a file whose name only starts with mcp-tools", () => {
    write(
      CLIENT_FILE,
      '"use client";\nimport { a } from "@/features/x/mcp-tools-count";\nexport const b = a;\n',
    );

    expect(checkClientBundles(root)).toEqual([]);
  });
});

describe("the check for files that import the tools", () => {
  it("allows the generated file and the MCP route", () => {
    write(
      GENERATED_FILE,
      'import { mcpTools } from "@/features/x/mcp-tools";\nexport const moduleMcpTools = [mcpTools];\n',
    );
    write(ROUTE, 'import { moduleMcpTools } from "@/mcp-tools.generated";\n');

    expect(findUnexpectedToolImports(root)).toEqual([]);
  });

  it("reports every other importer", () => {
    write("src/app/page.tsx", 'import "@/mcp-tools.generated";\n');
    write(
      "src/features/x/lib/a.ts",
      'export const a = () => import("../mcp-tools");\n',
    );

    expect(findUnexpectedToolImports(root)).toEqual([
      "src/app/page.tsx imports @/mcp-tools.generated",
      "src/features/x/lib/a.ts imports ../mcp-tools",
    ]);
  });

  it("reports the MCP SDK outside the mcp module and its route", () => {
    const sdk = 'import { McpServer } from "@modelcontextprotocol/server";\n';
    write(`${LIBRARY}types.ts`, sdk);
    write("src/features/x/service.ts", sdk);
    write("src/features/mcp/services/server-factory.ts", sdk);

    expect(findSdkImports(root)).toEqual([
      "src/features/x/service.ts imports @modelcontextprotocol/server",
      "src/shared/lib/mcp-tools/types.ts imports @modelcontextprotocol/server",
    ]);
  });

  it("reports a feature imported by the library", () => {
    write(
      `${LIBRARY}types.ts`,
      'import { b } from "../../../features/x/mcp-tools";\nexport const a = b;\n',
    );

    expect(findFeatureImportsOfTheLibrary(root)).toEqual([
      "src/shared/lib/mcp-tools/types.ts imports ../../../features/x/mcp-tools",
    ]);
  });
});

describe("the tools in this repository", () => {
  it("have their library where the checks look for it", () => {
    expect(
      listFiles(repoRoot, LIBRARY, (file) => !TEST_FILE.test(file)),
    ).toEqual(
      expect.arrayContaining([
        "src/shared/lib/mcp-tools/define-mcp-tools.ts",
        "src/shared/lib/mcp-tools/registry.ts",
        "src/shared/lib/mcp-tools/types.ts",
        "src/shared/lib/mcp-tools/wire-name.ts",
      ]),
    );
  });

  it("are imported only by the generated list, and the list only by the MCP route", () => {
    expect(findUnexpectedToolImports(repoRoot)).toEqual([]);
  });

  it("stay out of the worker graph", () => {
    expect(findWorkerGraphViolations(repoRoot)).toEqual([]);
  });

  it("stay out of the client bundles", () => {
    expect(checkClientBundles(repoRoot)).toEqual([]);
  });

  it("use the MCP SDK only in the mcp module and its route", () => {
    expect(findSdkImports(repoRoot)).toEqual([]);
  });

  it("have a library that imports no feature", () => {
    expect(findFeatureImportsOfTheLibrary(repoRoot)).toEqual([]);
  });
});
