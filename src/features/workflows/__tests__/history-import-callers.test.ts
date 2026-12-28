// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolvedPath } from "../../../../scripts/lib/architecture/import-specifiers";
import {
  listFiles,
  readRepoFile,
} from "../../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const ENTRY = "src/features/workflows/import";
const ENTRY_FILE = `${ENTRY}.ts`;
const IMPORT_MODULES = [
  ENTRY,
  "src/features/workflows/services/import-status-history",
];
const APP_DIRECTORY = "src/app/";
const DIRECTIVES = ["use server", "use client"];
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /(\/__tests__\/|\.(test|spec)\.tsx?$)/;

interface Use {
  specifier: string;
  passesOn: boolean;
}

function specifierOf(node: ts.Expression | undefined): string {
  return node !== undefined && ts.isStringLiteralLike(node) ? node.text : "";
}

function importIn(node: ts.Node): Use | undefined {
  if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
    return { specifier: specifierOf(node.moduleSpecifier), passesOn: false };
  }
  if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
    return { specifier: specifierOf(node.moduleSpecifier), passesOn: true };
  }
  const isDynamic =
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword;
  return isDynamic
    ? { specifier: specifierOf(node.arguments[0]), passesOn: false }
    : undefined;
}

function isDirective(node: ts.Node): boolean {
  return (
    ts.isExpressionStatement(node) &&
    ts.isStringLiteral(node.expression) &&
    DIRECTIVES.includes(node.expression.text)
  );
}

function isForbidden(file: string, source: string): boolean {
  const uses: Use[] = [];
  let isClosed = file.startsWith(APP_DIRECTORY);
  const visit = (node: ts.Node): void => {
    isClosed ||= isDirective(node);
    const found = importIn(node);
    if (found !== undefined) {
      uses.push(found);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false));
  return uses.some(
    ({ specifier, passesOn }) =>
      (isClosed || passesOn) &&
      IMPORT_MODULES.includes(resolvedPath(file, specifier) ?? ""),
  );
}

function forbiddenCallers(root: string): string[] {
  return listFiles(
    root,
    "src",
    (file) =>
      SOURCE_FILE.test(file) && !TEST_FILE.test(file) && file !== ENTRY_FILE,
  ).filter((file) => isForbidden(file, readRepoFile(root, file)));
}

const IMPORT =
  'import { importStatusHistory } from "@/features/workflows/import";\n';
const JOB_FILE = "src/features/invoices/services/jobs/import-invoices.ts";

describe("the check of who imports the history import", () => {
  let root: string;

  const write = (file: string, content: string) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "history-import-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [
      "a server action",
      "src/features/invoices/services/commands/import.ts",
      `"use server";\n${IMPORT}`,
    ],
    [
      "an action written inside a function",
      "src/features/invoices/components/import-form.tsx",
      `${IMPORT}export const Form = () => {\n  async function send() {\n    "use server";\n  }\n  return <form action={send} />;\n};\n`,
    ],
    ["a route", "src/app/api/import/route.ts", IMPORT],
    ["a page", "src/app/[locale]/(app)/invoices/page.tsx", IMPORT],
    [
      "a client component",
      "src/features/invoices/components/button.tsx",
      `"use client";\n${IMPORT}`,
    ],
    [
      "a route that loads it later",
      "src/app/api/import/route.ts",
      'export const load = () => import("@/features/workflows/import");\n',
    ],
    [
      "a server action that takes it by a relative path",
      "src/features/invoices/services/commands/import.ts",
      '"use server";\nimport * as history from "../../../workflows/import.ts";\n',
    ],
    [
      "a route that goes around the entry",
      "src/app/api/import/route.ts",
      'import { importStatusHistory } from "@/features/workflows/services/import-status-history";\n',
    ],
    [
      "a file that passes it on under another path",
      "src/features/invoices/services/history.ts",
      'export { importStatusHistory } from "@/features/workflows/import";\n',
    ],
  ])("names %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root)).toEqual([file]);
  });

  it.each([
    ["a job", JOB_FILE, IMPORT],
    ["the steps of an import", "src/features/invoices/old-app.ts", IMPORT],
    [
      "a page that uses only a type",
      "src/app/[locale]/(app)/invoices/page.tsx",
      'import type { ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a server action that uses the ordinary API",
      "src/features/invoices/services/commands/submit.ts",
      '"use server";\nimport { runTransition } from "@/features/workflows/api";\n',
    ],
    ["a test", "src/app/api/import/__tests__/route.test.ts", IMPORT],
  ])("accepts %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root)).toEqual([]);
  });
});

describe("the import of a history in this project", () => {
  it("has its own entry", () => {
    expect(fs.existsSync(path.join(repoRoot, ENTRY_FILE))).toBe(true);
  });

  it("is used by no server action, route, page or client component, and is not passed on", () => {
    expect(forbiddenCallers(repoRoot)).toEqual([]);
  });
});
