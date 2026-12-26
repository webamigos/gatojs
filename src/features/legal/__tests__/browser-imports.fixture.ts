import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { resolvedRepoPath } from "../../../../scripts/lib/architecture/client-imports";

const SOURCE_FILE = /\.tsx?$/;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

export interface PackageImport {
  specifier: string;
  chain: string[];
}

export interface BrowserImports {
  files: string[];
  packages: PackageImport[];
}

function withoutTypes(file: string, source: string): string {
  return ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ESNext,
      isolatedModules: true,
    },
  }).outputText;
}

function isImportCall(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  );
}

function specifierNode(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  return isImportCall(node) ? node.arguments[0] : undefined;
}

function runtimeSpecifiers(file: string, source: string): string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    const specifier = specifierNode(node);
    if (specifier !== undefined && ts.isStringLiteralLike(specifier)) {
      specifiers.push(specifier.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      "module.js",
      withoutTypes(file, source),
      ts.ScriptTarget.Latest,
    ),
  );
  return specifiers;
}

function existingFile(
  root: string,
  importer: string,
  specifier: string,
  base: string,
): string {
  const found = RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (candidate) =>
      fs
        .statSync(path.join(root, candidate), { throwIfNoEntry: false })
        ?.isFile() === true,
  );
  if (found === undefined) {
    throw new Error(`${importer} imports ${specifier}, which does not exist`);
  }
  return found;
}

export function browserImports(root: string, entry: string): BrowserImports {
  const chains = new Map<string, string[]>([[entry, [entry]]]);
  const packages: PackageImport[] = [];
  for (const [file, chain] of chains) {
    if (!SOURCE_FILE.test(file)) {
      continue;
    }
    const source = fs.readFileSync(path.join(root, file), "utf8");
    for (const specifier of runtimeSpecifiers(file, source)) {
      const base = resolvedRepoPath(file, specifier);
      if (base === null) {
        packages.push({ specifier, chain });
        continue;
      }
      const target = existingFile(root, file, specifier, base);
      if (!chains.has(target)) {
        chains.set(target, [...chain, target]);
      }
    }
  }
  return { files: [...chains.keys()], packages };
}

export function describeImport({ specifier, chain }: PackageImport): string {
  return [...chain, specifier].join(" -> ");
}

export function isFullZod({ specifier }: PackageImport): boolean {
  return (
    specifier === "zod" ||
    (specifier.startsWith("zod/") && specifier !== "zod/mini")
  );
}
