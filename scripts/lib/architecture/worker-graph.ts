import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { isReactEmailPath } from "../../../src/shared/lib/mail/react-email-paths";
import { resolvedPath } from "./import-specifiers";
import { listFiles, readRepoFile } from "./repo-files";

export const WORKER_ROOT_FILES =
  /^src\/(server-registry\.generated\.ts|features\/[^/]+\/(jobs|subscribers|events|audit-sink|command-hooks|setup|auth|module|mail-transport|signup|signup\.server|workflows)\.ts)$/;

export const WORKER_SESSION_FILES = [
  "src/shared/lib/auth/org-context.ts",
  "src/shared/lib/auth/require-module-access.ts",
  "src/shared/lib/auth/helpers.ts",
  "src/i18n/routing.ts",
] as const;

const NEXT_PACKAGES = ["next", "next-intl"];
const REACT_PACKAGES = ["react", "react-dom"];
const REACT_EMAIL_SCOPE = "@react-email/";
const CLIENT_REGISTRIES = ["@/modules.generated", "@/modules.client.generated"];
const MCP_TOOL_MODULES =
  /^src\/(mcp-tools\.generated|features\/[^/]+\/mcp-tools|shared\/lib\/mcp-tools(\/.*)?)$/;
const SOURCE_ROOT = "src/";
const ALIAS_ROOT = "@/";
const RELATIVE_SPECIFIER = /^\.\.?\//;
const SOURCE_FILE = /\.tsx?$/;
const COMPONENT_FILE = /\.tsx$/;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const CHAIN_SEPARATOR = " → ";

function isPackage(specifier: string, name: string): boolean {
  return specifier === name || specifier.startsWith(`${name}/`);
}

function isSessionFile(file: string): boolean {
  return (WORKER_SESSION_FILES as readonly string[]).includes(file);
}

function isMcpToolModule(file: string, specifier: string): boolean {
  const target = resolvedPath(file, specifier);
  return target !== null && MCP_TOOL_MODULES.test(target);
}

function forbiddenSpecifier(file: string, specifier: string): boolean {
  if (
    CLIENT_REGISTRIES.includes(specifier) ||
    isMcpToolModule(file, specifier)
  ) {
    return true;
  }
  if (NEXT_PACKAGES.some((name) => isPackage(specifier, name))) {
    return !isSessionFile(file);
  }
  const isReact =
    REACT_PACKAGES.some((name) => isPackage(specifier, name)) ||
    specifier.startsWith(REACT_EMAIL_SCOPE);
  return isReact && !isReactEmailPath(file);
}

function runtimeSpecifiers(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    COMPONENT_FILE.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      if (!node.importClause?.isTypeOnly) {
        specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly && node.moduleSpecifier !== undefined) {
        specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

function isRepoFile(root: string, file: string): boolean {
  const full = path.join(root, file);
  return fs.existsSync(full) && fs.statSync(full).isFile();
}

function resolveSource(
  root: string,
  file: string,
  specifier: string,
): string | null {
  let base: string;
  if (specifier.startsWith(ALIAS_ROOT)) {
    base = `${SOURCE_ROOT}${specifier.slice(ALIAS_ROOT.length)}`;
  } else if (RELATIVE_SPECIFIER.test(specifier)) {
    base = path.posix.join(path.posix.dirname(file), specifier);
  } else {
    return null;
  }
  const found = RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (candidate) => SOURCE_FILE.test(candidate) && isRepoFile(root, candidate),
  );
  return found ?? null;
}

function chainTo(file: string, parents: Map<string, string | null>): string[] {
  const chain: string[] = [];
  let current: string | null | undefined = file;
  while (current !== null && current !== undefined) {
    chain.unshift(current);
    current = parents.get(current);
  }
  return chain;
}

function violationsFrom(root: string, start: string): string[] {
  const parents = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  const reported = new Map<string, string>();
  const report = (offence: string, importer: string) => {
    if (!reported.has(offence)) {
      reported.set(
        offence,
        `${start} reaches ${offence} via ${chainTo(importer, parents).join(CHAIN_SEPARATOR)}`,
      );
    }
  };
  while (queue.length > 0) {
    const file = queue.shift() as string;
    for (const specifier of runtimeSpecifiers(file, readRepoFile(root, file))) {
      if (forbiddenSpecifier(file, specifier)) {
        report(specifier, file);
        continue;
      }
      const target = resolveSource(root, file, specifier);
      if (target === null || parents.has(target)) {
        continue;
      }
      if (COMPONENT_FILE.test(target) && !isReactEmailPath(target)) {
        report(target, file);
        continue;
      }
      parents.set(target, file);
      queue.push(target);
    }
  }
  return [...reported.values()];
}

export function findWorkerGraphViolations(root: string): string[] {
  return listFiles(root, "src", (file) => WORKER_ROOT_FILES.test(file)).flatMap(
    (start) => violationsFrom(root, start),
  );
}
