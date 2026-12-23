// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SCANNED_DIRECTORIES = ["src", "scripts"];
const SKIPPED_DIRECTORIES = [
  "scripts/gato",
  "src/generated",
  "src/test",
  "node_modules",
  "__tests__",
];
const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_OR_GENERATED_FILE = /\.(test|spec|generated)\.[^.]+$/;
const ONE_LOCALE_MESSAGE_FILE =
  /(^|\/)(i18n|app\/messages)\/[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?\.json$/;

function isProductionFile(file: string): boolean {
  const inSkippedDirectory = SKIPPED_DIRECTORIES.some((directory) =>
    `/${file}`.includes(`/${directory}/`),
  );
  return (
    SOURCE_FILE.test(file) &&
    !TEST_OR_GENERATED_FILE.test(file) &&
    !inSkippedDirectory
  );
}

function importedSpecifier(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isExternalModuleReference(node)) {
    return node.expression;
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return node.argument.literal;
  }
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  ) {
    return node.arguments[0];
  }
  return undefined;
}

function fixedLocaleImports(file: string, source: string): string[] {
  if (!source.includes(".json")) {
    return [];
  }
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    const specifier = importedSpecifier(node);
    if (specifier !== undefined && ts.isStringLiteralLike(specifier)) {
      const target = specifier.text.startsWith(".")
        ? path.posix.join(path.posix.dirname(file), specifier.text)
        : specifier.text;
      if (ONE_LOCALE_MESSAGE_FILE.test(target)) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          specifier.getStart(sourceFile),
        );
        found.push(`${file}:${line + 1} imports ${specifier.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function productionFiles(root: string): string[] {
  return SCANNED_DIRECTORIES.filter((directory) =>
    fs.existsSync(path.join(root, directory)),
  )
    .flatMap((directory) =>
      fs
        .readdirSync(path.join(root, directory), {
          recursive: true,
          encoding: "utf8",
        })
        .map((entry) => `${directory}/${entry.split(path.sep).join("/")}`),
    )
    .filter(isProductionFile)
    .sort();
}

const FILE = "src/features/notes/services/a.ts";

describe("an import of the messages of one locale", () => {
  it.each([
    [
      "a default import",
      'import messages from "@/features/users/i18n/en.json";',
      "src/features/notes/services/a.ts:2 imports @/features/users/i18n/en.json",
    ],
    [
      "an import with attributes",
      'import messages from "@/app/messages/pl.json" with { type: "json" };',
      "src/features/notes/services/a.ts:2 imports @/app/messages/pl.json",
    ],
    [
      "a type import",
      'import type messages from "@/app/messages/en.json";',
      "src/features/notes/services/a.ts:2 imports @/app/messages/en.json",
    ],
    [
      "a relative import",
      "import messages from '../i18n/de.json';",
      "src/features/notes/services/a.ts:2 imports ../i18n/de.json",
    ],
    [
      "a language with a region",
      'import messages from "../i18n/pt-BR.json";',
      "src/features/notes/services/a.ts:2 imports ../i18n/pt-BR.json",
    ],
    [
      "a language with a numeric region",
      'import messages from "../i18n/es-419.json";',
      "src/features/notes/services/a.ts:2 imports ../i18n/es-419.json",
    ],
    [
      "a re-export",
      'export { default } from "../i18n/en.json";',
      "src/features/notes/services/a.ts:2 imports ../i18n/en.json",
    ],
    [
      "a dynamic import",
      'export const load = () => import("@/app/messages/en.json");',
      "src/features/notes/services/a.ts:2 imports @/app/messages/en.json",
    ],
    [
      "a dynamic import of a template without variables",
      "export const load = () => import(`@/app/messages/en.json`);",
      "src/features/notes/services/a.ts:2 imports @/app/messages/en.json",
    ],
    [
      "a require",
      'export const messages = require("../i18n/en.json");',
      "src/features/notes/services/a.ts:2 imports ../i18n/en.json",
    ],
    [
      "an import type",
      'export type Messages = typeof import("../i18n/en.json");',
      "src/features/notes/services/a.ts:2 imports ../i18n/en.json",
    ],
  ])("through %s is reported with its line", (_name, source, problem) => {
    expect(fixedLocaleImports(FILE, `export const a = 1;\n${source}`)).toEqual([
      problem,
    ]);
  });

  it("is reported for a file next to the messages", () => {
    expect(
      fixedLocaleImports(
        "src/features/notes/i18n/index.ts",
        'import messages from "./en.json";',
      ),
    ).toEqual(["src/features/notes/i18n/index.ts:1 imports ./en.json"]);
  });

  it("is reported once for each import", () => {
    expect(
      fixedLocaleImports(
        FILE,
        'import en from "../i18n/en.json";\nimport pl from "../i18n/pl.json";',
      ),
    ).toEqual([
      "src/features/notes/services/a.ts:1 imports ../i18n/en.json",
      "src/features/notes/services/a.ts:2 imports ../i18n/pl.json",
    ]);
  });

  it.each([
    [
      "the locale is a variable",
      "export const load = (locale: string) => import(`@/app/messages/${locale}.json`);",
    ],
    [
      "the messages come from the loader",
      'import { loadMessages } from "@/i18n/load-messages";',
    ],
    [
      "the JSON file is not a locale",
      'import schema from "../i18n/settings.json";',
    ],
    [
      "the JSON file is in another directory",
      'import data from "../data/en.json";',
    ],
    [
      "a module bundles its own texts outside the project's locales",
      'import en from "./messages/en.json";',
    ],
    [
      "the path is only text",
      'export const file = "src/app/messages/en.json";',
    ],
    ["the import is in a comment", '// import a from "../i18n/en.json";'],
  ])("is not reported when %s", (_name, source) => {
    expect(fixedLocaleImports(FILE, source)).toEqual([]);
  });
});

describe("the files that are checked", () => {
  it.each([
    "src/features/notes/services/a.ts",
    "src/app/[locale]/(app)/notes/page.tsx",
    "scripts/notes.ts",
    "scripts/lib/notes.mjs",
    "src/features/test/a.ts",
  ])("%s is", (file) => {
    expect(isProductionFile(file)).toBe(true);
  });

  it.each([
    "src/features/notes/__tests__/fixture.ts",
    "src/features/notes/a.test.ts",
    "src/features/notes/a.spec.tsx",
    "src/test/intl.tsx",
    "src/server-registry.generated.ts",
    "src/generated/prisma/client.ts",
    "scripts/gato/generate.ts",
    "src/app/messages/en.json",
  ])("%s is not", (file) => {
    expect(isProductionFile(file)).toBe(false);
  });
});

describe("the production code of this repository", () => {
  it("imports no message file of one fixed locale", () => {
    const files = productionFiles(repoRoot);

    expect(files).toContain("src/i18n/load-messages.ts");
    expect(
      files.flatMap((file) =>
        fixedLocaleImports(
          file,
          fs.readFileSync(path.join(repoRoot, file), "utf8"),
        ),
      ),
    ).toEqual([]);
  });
});
