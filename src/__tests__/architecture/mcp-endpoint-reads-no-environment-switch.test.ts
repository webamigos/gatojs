// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const ROUTE = "src/app/api/mcp/route.ts";
const RESOLVER = "src/features/mcp/services/principal-resolver.ts";
const SCANNED_DIRECTORIES = ["src/app/api/mcp", "src/features/mcp"];
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const ALLOWED_VARIABLES: ReadonlySet<string> = new Set([
  "APP_URL",
  "MCP_ALLOWED_ORIGINS",
  "MCP_RATE_LIMIT_PER_MINUTE",
]);
const ENVIRONMENT_NAMES: ReadonlySet<string> = new Set([
  "process",
  "env",
  "NODE_ENV",
  "TARGET_ENV",
]);
const ENVIRONMENT_MODULES = /^((node:)?process|@gatojs\/env|@\/env)$/;
// WHY: this file declares the variables of the module; it reads none of them.
const DECLARATION_FILE = "src/features/mcp/env.ts";

function withoutTypes(node: ts.Node): ts.Node {
  return ts.isAsExpression(node.parent) ||
    ts.isParenthesizedExpression(node.parent) ||
    ts.isNonNullExpression(node.parent) ||
    ts.isSatisfiesExpression(node.parent)
    ? withoutTypes(node.parent)
    : node;
}

function variableReadFrom(environment: ts.Node): string | null {
  const { parent } = withoutTypes(environment);
  return ts.isPropertyAccessExpression(parent) ? parent.name.text : null;
}

function isAllowedImport(node: ts.ImportDeclaration): boolean {
  const { importClause, moduleSpecifier } = node;
  if (!ENVIRONMENT_MODULES.test((moduleSpecifier as ts.StringLiteral).text)) {
    return true;
  }
  const names = importClause?.namedBindings;
  return (
    (moduleSpecifier as ts.StringLiteral).text === "@/env" &&
    names !== undefined &&
    ts.isNamedImports(names) &&
    importClause?.name === undefined &&
    names.elements.every(
      (element) =>
        element.isTypeOnly ||
        importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
        (element.name.text === "env" && element.propertyName === undefined),
    )
  );
}

function isTakenFromEnvModule(node: ts.Identifier): boolean {
  const { parent: element } = node;
  if (!ts.isBindingElement(element) || element.propertyName !== undefined) {
    return false;
  }
  const declaration = element.parent.parent;
  return (
    ts.isVariableDeclaration(declaration) &&
    /^await import\("@\/env"\)$/.test(declaration.initializer?.getText() ?? "")
  );
}

function isAllowedUse(node: ts.Identifier | ts.StringLiteralLike): boolean {
  if (ts.isImportSpecifier(node.parent)) {
    return true;
  }
  if (!ts.isIdentifier(node) || !["process", "env"].includes(node.text)) {
    return false;
  }
  if (node.text === "process") {
    return variableReadFrom(node) === "env";
  }
  if (isTakenFromEnvModule(node)) {
    return true;
  }
  const { parent } = node;
  const isEnvOfProcess =
    ts.isPropertyAccessExpression(parent) &&
    parent.name === node &&
    parent.expression.getText() === "process";
  const variable = variableReadFrom(isEnvOfProcess ? parent : node);
  return variable !== null && ALLOWED_VARIABLES.has(variable);
}

function environmentReads(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: string[] = [];
  const report = (node: ts.Node) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    found.push(`${file}:${line + 1}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      if (!isAllowedImport(node)) {
        report(node);
      }
      return;
    }
    const isEnvironmentName =
      (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      ENVIRONMENT_NAMES.has(node.text);
    const isEnvironmentModule =
      ts.isStringLiteralLike(node) &&
      ts.isCallExpression(node.parent) &&
      node.text !== "@/env" &&
      ENVIRONMENT_MODULES.test(node.text);
    if ((isEnvironmentName && !isAllowedUse(node)) || isEnvironmentModule) {
      report(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...new Set(found)];
}

function environmentReadsIn(root: string): string[] {
  return SCANNED_DIRECTORIES.flatMap((directory) =>
    listFiles(
      root,
      directory,
      (file) =>
        SOURCE_FILE.test(file) &&
        !TEST_FILE.test(file) &&
        file !== DECLARATION_FILE,
    ),
  ).flatMap((file) => environmentReads(file, readRepoFile(root, file)));
}

describe("the check for environment variables of the MCP endpoint", () => {
  let root: string;

  function write(file: string, content: string) {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-environment-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    'import { env } from "@/env"; const a = env.APP_URL;',
    'import { env, type CoreEnv } from "@/env"; const a = (env as CoreEnv & McpEnv).MCP_ALLOWED_ORIGINS;',
    'const { env } = await import("@/env"); const a = env.MCP_RATE_LIMIT_PER_MINUTE;',
    "const a = process.env.APP_URL;",
    "const environment = 1;",
  ])("allows %s", (content) => {
    write(ROUTE, content);

    expect(environmentReadsIn(root)).toEqual([]);
  });

  it.each([
    'if (process.env.NODE_ENV === "development") skip();',
    "if (process.env.MCP_SKIP_AUTH) skip();",
    'if (process.env["MCP_SKIP_AUTH"]) skip();',
    'if (process["env"].MCP_SKIP_AUTH) skip();',
    "if (globalThis.process.env.MCP_SKIP_AUTH) skip();",
    "const { MCP_SKIP_AUTH } = process.env;",
    "const { env } = process;",
    "const everything = process;",
    "const everything = process.env;",
    "if (import.meta.env.DEV) skip();",
    'import { env } from "@/env"; if (env.TARGET_ENV === "development") skip();',
    'import { env } from "@/env"; if ((env as McpEnv).MCP_SKIP_AUTH) skip();',
    'import { env } from "@/env"; const { MCP_SKIP_AUTH } = env;',
    'import { env as settings } from "@/env"; settings.MCP_SKIP_AUTH;',
    'import * as settings from "@/env"; settings.env.APP_URL;',
    'import { env } from "node:process"; env.APP_URL;',
    'import { resolveTargetEnv } from "@gatojs/env"; resolveTargetEnv();',
    'const kit = await import("@gatojs/env");',
    'const { env: settings } = await import("@/env"); settings.MCP_SKIP_AUTH;',
    'const { env } = await import("@/env"); if (env.MCP_SKIP_AUTH) skip();',
  ])("reports %s", (content) => {
    write(RESOLVER, content);

    expect(environmentReadsIn(root)).toEqual([`${RESOLVER}:1`]);
  });

  it("leaves tests and the declaration of the variables alone", () => {
    const read = "process.env.MCP_SKIP_AUTH;";
    write(DECLARATION_FILE, read);
    write("src/features/mcp/__tests__/a.test.ts", read);
    write("src/features/api-keys/services/a.ts", read);

    expect(environmentReadsIn(root)).toEqual([]);
  });
});

describe("the MCP endpoint in this repository", () => {
  it("has its route and its resolver where the check looks for them", () => {
    expect(fs.existsSync(path.join(repoRoot, ROUTE))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, RESOLVER))).toBe(true);
  });

  it("reads no environment variable that could switch a check off", () => {
    expect(environmentReadsIn(repoRoot)).toEqual([]);
  });
});
