// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const TRANSPORT = path.resolve(
  import.meta.dirname,
  "../../shared/lib/outbound/transport.ts",
);
const FETCH_CLIENTS =
  /^(?:node:)?(?:undici|node-fetch|cross-fetch|axios|got|ky)$/;

interface Findings {
  fetchUses: number;
  imports: string[];
  exported: string[];
}

function inspect(source: string): Findings {
  const file = ts.createSourceFile(
    "transport.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: Findings = { fetchUses: 0, imports: [], exported: [] };

  const visit = (node: ts.Node) => {
    if (
      (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      node.text === "fetch"
    ) {
      found.fetchUses += 1;
    }
    if (ts.isStringLiteralLike(node) && isModuleName(node)) {
      found.imports.push(node.text);
    }
    if (
      ts.isFunctionDeclaration(node) &&
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
    ) {
      found.exported.push(String(node.name?.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function isModuleName({ parent }: ts.Node): boolean {
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    (ts.isCallExpression(parent) &&
      (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
        parent.expression.getText() === "require"))
  );
}

describe("the check for fetch", () => {
  it.each([
    ["a call", "await fetch(url);"],
    ["a call on globalThis", "globalThis.fetch(url);"],
    ["a property in brackets", 'globalThis["fetch"](url);'],
    ["an alias", "const send = fetch;"],
  ])("finds %s", (_name, source) => {
    expect(inspect(source).fetchUses).toBe(1);
  });

  it("does not find the name of an error class or of a file", () => {
    const { fetchUses } = inspect(
      'import { SafeFetchError } from "./safe-fetch-error";\nthrow new SafeFetchError("dns");',
    );

    expect(fetchUses).toBe(0);
  });

  it("finds a client that is built on fetch", () => {
    const { imports } = inspect(
      'import { request } from "undici";\nconst ky = await import("ky");',
    );

    expect(imports.filter((name) => FETCH_CLIENTS.test(name))).toEqual([
      "undici",
      "ky",
    ]);
  });
});

describe("the outbound transport", () => {
  const findings = inspect(fs.readFileSync(TRANSPORT, "utf8"));

  it("opens and sends a request from the same file", () => {
    expect(findings.exported).toEqual(
      expect.arrayContaining(["openOutbound", "sendOutbound"]),
    );
  });

  it("uses node:http and node:https, because fetch ends an answer that is silent for 5 minutes", () => {
    expect(findings.imports).toEqual(
      expect.arrayContaining(["node:http", "node:https"]),
    );
    expect(findings.fetchUses).toBe(0);
    expect(findings.imports.filter((name) => FETCH_CLIENTS.test(name))).toEqual(
      [],
    );
  });
});
