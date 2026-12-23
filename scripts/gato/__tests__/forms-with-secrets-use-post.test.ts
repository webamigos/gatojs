// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const hasGato = fs.existsSync(path.join(repoRoot, "gato/gato.json"));

const SECRET_COMPONENT = "PasswordInput";
const SECRET_VALUES = new Set([
  "password",
  "one-time-code",
  "current-password",
  "new-password",
]);
const SECRET_PROPERTIES = new Set(["type", "autocomplete"]);

interface Scan {
  hasSecretField: boolean;
  formsWithoutPost: number[];
}

function componentFiles(directory: string): string[] {
  return fs
    .readdirSync(path.join(repoRoot, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        return entry.name === "__tests__" ? [] : componentFiles(relative);
      }
      return /\.(tsx|jsx)$/.test(entry.name) &&
        !/\.(test|spec)\./.test(entry.name)
        ? [relative]
        : [];
    });
}

function valueOf(
  node: ts.JsxAttribute | ts.PropertyAssignment,
): ts.Node | undefined {
  const { initializer } = node;
  return initializer !== undefined && ts.isJsxExpression(initializer)
    ? initializer.expression
    : initializer;
}

function holdsSecretValue(node: ts.Node | undefined): boolean {
  if (node === undefined) {
    return false;
  }
  if (ts.isConditionalExpression(node)) {
    return holdsSecretValue(node.whenTrue) || holdsSecretValue(node.whenFalse);
  }
  return ts.isStringLiteralLike(node) && SECRET_VALUES.has(node.text);
}

function isSecretField(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    return node.tagName.getText(sourceFile) === SECRET_COMPONENT;
  }
  return (
    (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) &&
    SECRET_PROPERTIES.has(node.name.getText(sourceFile).toLowerCase()) &&
    holdsSecretValue(valueOf(node))
  );
}

function sendsWithPost(
  form: ts.JsxOpeningLikeElement,
  sourceFile: ts.SourceFile,
): boolean {
  return form.attributes.properties.some((attribute) => {
    if (
      !ts.isJsxAttribute(attribute) ||
      attribute.name.getText(sourceFile) !== "method"
    ) {
      return false;
    }
    const value = valueOf(attribute);
    return (
      value !== undefined &&
      ts.isStringLiteralLike(value) &&
      value.text.toLowerCase() === "post"
    );
  });
}

function scan(source: string): Scan {
  const sourceFile = ts.createSourceFile(
    "form.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: Scan = { hasSecretField: false, formsWithoutPost: [] };

  function visit(node: ts.Node): void {
    if (isSecretField(node, sourceFile)) {
      found.hasSecretField = true;
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(sourceFile) === "form" &&
      !sendsWithPost(node, sourceFile)
    ) {
      const start = node.getStart(sourceFile);
      found.formsWithoutPost.push(
        sourceFile.getLineAndCharacterOfPosition(start).line + 1,
      );
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function problemLines(source: string): number[] {
  const { hasSecretField, formsWithoutPost } = scan(source);
  return hasSecretField ? formsWithoutPost : [];
}

function read(file: string): string {
  return fs.readFileSync(path.join(repoRoot, file), "utf8");
}

describe("forms with a password or one-time-code field", () => {
  it('have method="post", so a submit before the page is ready keeps the value out of the address', () => {
    expect(
      componentFiles("src").flatMap((file) =>
        problemLines(read(file)).map((line) => `${file}:${line}`),
      ),
    ).toEqual([]);
  });

  it.runIf(hasGato)(
    "are found in every component that has such a field",
    () => {
      expect(
        componentFiles("src")
          .filter((file) => scan(read(file)).hasSecretField)
          .sort(),
      ).toEqual([
        "src/components/ui/password-input.tsx",
        "src/features/auth/components/change-password-form.tsx",
        "src/features/auth/components/password-token-form.tsx",
        "src/features/auth/components/sign-in-form.tsx",
        "src/features/auth/components/sign-up-form.tsx",
        "src/features/auth/components/two-factor-form.tsx",
        "src/features/auth/components/two-factor-password-form.tsx",
        "src/features/auth/components/two-factor-setup.tsx",
      ]);
    },
  );
});

describe("the detector", () => {
  it.each([
    ["a password component", "<form><PasswordInput /></form>"],
    ["a password input", '<form><input type="password" /></form>'],
    [
      "an input that can show the password",
      '<form><input type={show ? "text" : "password"} /></form>',
    ],
    ["a one-time code", '<form><input autoComplete="one-time-code" /></form>'],
    ["the method get", '<form method="get"><PasswordInput /></form>'],
    ["an unknown method", "<form method={method}><PasswordInput /></form>"],
    [
      "the method only on another form",
      '<><form method="post"><PasswordInput /></form><form /></>',
    ],
  ])("reports a form with %s", (_case, markup) => {
    expect(problemLines(`const view = ${markup};`)).toEqual([1]);
  });

  it("reports a form whose field gets its properties from an object", () => {
    expect(
      problemLines(
        'const field = { autoComplete: "one-time-code" };\nconst view = <form><input {...field} /></form>;',
      ),
    ).toEqual([2]);
  });

  it.each([
    ["with the method post", '<form method="post"><PasswordInput /></form>'],
    ["in braces", '<form method={"post"}><PasswordInput /></form>'],
    ["without a secret field", '<form><input type="text" /></form>'],
  ])("accepts a form %s", (_case, markup) => {
    expect(problemLines(`const view = ${markup};`)).toEqual([]);
  });
});
