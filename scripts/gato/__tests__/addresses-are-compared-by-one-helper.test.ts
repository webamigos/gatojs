import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { readSourceMap } from "../../../src/__tests__/architecture/source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const HELPER = "src/shared/lib/email-filter.ts";
const NOT_CHECKED =
  /(^|\/)(__tests__|generated)\/|\.generated\.ts$|\.(test|spec)\.tsx?$/;

function keyOf(property: ts.ObjectLiteralElementLike): string | null {
  return property.name !== undefined &&
    (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
    ? property.name.text
    : null;
}

function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node)
    ? unwrapped(node.expression)
    : node;
}

function isInsensitiveEquals(node: ts.Node): boolean {
  if (!ts.isObjectLiteralExpression(node)) {
    return false;
  }
  const insensitive = node.properties.some(
    (property) =>
      keyOf(property) === "mode" &&
      ts.isPropertyAssignment(property) &&
      unwrapped(property.initializer)
        .getText()
        .match(/^(["'`]insensitive["'`]|(\w+\.)*QueryMode\.insensitive)$/) !==
        null,
  );
  return (
    insensitive &&
    node.properties.some((property) => keyOf(property) === "equals")
  );
}

function findInsensitiveEquals(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(([file]) => file !== HELPER && !NOT_CHECKED.test(file))
    .flatMap(([file, source]) => {
      const sourceFile = ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      const found: string[] = [];
      const visit = (node: ts.Node): void => {
        if (isInsensitiveEquals(node)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(),
          );
          found.push(`${file}:${line + 1}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
      return found;
    });
}

const FILE = "src/features/x/services/a.ts";
const FILTER = 'const filter = { equals: email, mode: "insensitive" };';

describe("finding a case-insensitive equals filter", () => {
  it.each([
    ["on one line", FILTER],
    ["with mode first", "const f = { mode: 'insensitive', equals: email };"],
    ["with a shorthand value", 'const f = { equals, mode: "insensitive" };'],
    [
      "with quoted keys and as const",
      'const f = { "equals": email, "mode": "insensitive" as const };',
    ],
    [
      "with the Prisma enum",
      "const f = { equals: email, mode: Prisma.QueryMode.insensitive };",
    ],
  ])("reports it %s", (_label, source) => {
    expect(findInsensitiveEquals(new Map([[FILE, source]]))).toEqual([
      "src/features/x/services/a.ts:1",
    ]);
  });

  it("reports the line of a filter inside a query", () => {
    const source = [
      "prisma.invitation.findFirst({",
      "  where: {",
      '    email: { equals: email, mode: "insensitive" },',
      "  },",
      "});",
    ].join("\n");

    expect(findInsensitiveEquals(new Map([[FILE, source]]))).toEqual([
      "src/features/x/services/a.ts:3",
    ]);
  });

  it.each([
    ["contains", 'const f = { contains: text, mode: "insensitive" };'],
    ["equals without a mode", "const f = { equals: email };"],
    [
      "equals and mode in different objects",
      'const f = { a: { equals: email }, b: { mode: "insensitive" } };',
    ],
    ["a text", "const text = '{ equals: email, mode: \"insensitive\" }';"],
  ])("leaves out %s", (_label, source) => {
    expect(findInsensitiveEquals(new Map([[FILE, source]]))).toEqual([]);
  });

  it.each([
    HELPER,
    "src/generated/prisma/models/User.ts",
    "src/server-registry.generated.ts",
    "src/shared/lib/__tests__/x.test.ts",
  ])("does not check %s", (file) => {
    expect(findInsensitiveEquals(new Map([[file, FILTER]]))).toEqual([]);
  });
});

describe("the repository", () => {
  it("compares addresses without letter case only through sameEmail(email) from src/shared/lib/email-filter.ts", () => {
    const files = readSourceMap(repoRoot, ["src", "scripts", "packages"]);

    expect(files.has("src/shared/lib/auth/signup-decision.ts")).toBe(true);
    expect(findInsensitiveEquals(files)).toEqual([]);
    expect(files.has(HELPER)).toBe(true);
  });
});
