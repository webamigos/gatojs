// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const MOCK_CALLS = ["mock", "doMock"];
const MODES = ["warn", "error"];
const MODE_PATH = "default.security.requestTenantGuard";

function moduleNameOf(argument: ts.Expression | undefined): string {
  if (argument === undefined) {
    return "";
  }
  if (ts.isStringLiteralLike(argument)) {
    return argument.text;
  }
  return ts.isCallExpression(argument) &&
    argument.expression.kind === ts.SyntaxKind.ImportKeyword
    ? moduleNameOf(argument.arguments[0])
    : "";
}

function replacesProjectConfig(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.expression.getText() === "vi" &&
    MOCK_CALLS.includes(node.expression.name.text) &&
    /(^|\/)gato\.config(\.ts)?$/.test(moduleNameOf(node.arguments[0]))
  );
}

function propertyPath(node: ts.Node): string[] {
  if (ts.isSourceFile(node)) {
    return [];
  }
  const outer = propertyPath(node.parent);
  return ts.isPropertyAssignment(node)
    ? [...outer, node.name.getText()]
    : outer;
}

function statesGuardMode(node: ts.Node): boolean {
  if (
    ts.isPropertyAssignment(node) &&
    propertyPath(node).join(".") === MODE_PATH &&
    ts.isStringLiteralLike(node.initializer) &&
    MODES.includes(node.initializer.text)
  ) {
    return true;
  }
  return ts.forEachChild(node, statesGuardMode) ?? false;
}

function configReplacements(source: string): { statesMode: boolean }[] {
  const found: { statesMode: boolean }[] = [];
  const visit = (node: ts.Node): void => {
    if (replacesProjectConfig(node)) {
      found.push({ statesMode: statesGuardMode(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("probe.ts", source, ts.ScriptTarget.Latest, true));
  return found;
}

function integrationTests(): { file: string; source: string }[] {
  return ["src", "scripts"].flatMap((root) =>
    readdirSync(path.join(repoRoot, root), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((file) => file.endsWith(".integration.test.ts"))
      .map((file) => ({
        file: path.posix.join(root, file.split(path.sep).join("/")),
        source: readFileSync(path.join(repoRoot, root, file), "utf8"),
      })),
  );
}

describe("integration tests that replace the project config", () => {
  it("state requestTenantGuard in the replacement, because without it a refused query is only a warning", () => {
    const silent = integrationTests()
      .filter(({ source }) =>
        configReplacements(source).some(({ statesMode }) => !statesMode),
      )
      .map(({ file }) => file);

    expect(silent).toEqual([]);
  });

  it("are found by the check", () => {
    const replacing = integrationTests()
      .filter(({ source }) => configReplacements(source).length > 0)
      .map(({ file }) => file);

    expect(replacing).toContain(
      "src/shared/lib/tenant-scope/__tests__/request-organization.integration.test.ts",
    );
    expect(replacing).toContain(
      "scripts/__tests__/admin-create-passwords-off.integration.test.ts",
    );
  });
});

describe("the check of a config replacement", () => {
  it.each([
    [
      "an empty config",
      `vi.mock("@/gato.config", () => ({ default: {} }));`,
      [{ statesMode: false }],
    ],
    [
      "a config held in a variable",
      `vi.mock("@/gato.config", () => ({ default: settings }));`,
      [{ statesMode: false }],
    ],
    [
      "a mode stated only outside the replacement",
      `const other = { requestTenantGuard: "error" };
       vi.mock("@/gato.config", () => ({ default: {} }));`,
      [{ statesMode: false }],
    ],
    [
      "a mode stated next to the default export",
      `vi.mock("@/gato.config", () => ({ default: {}, other: { requestTenantGuard: "error" } }));`,
      [{ statesMode: false }],
    ],
    [
      "a mode stated in security next to the default export",
      `vi.mock("@/gato.config", () => ({ default: {}, security: { requestTenantGuard: "error" } }));`,
      [{ statesMode: false }],
    ],
    [
      "a mode stated in the default export, outside security",
      `vi.mock("@/gato.config", () => ({ default: { requestTenantGuard: "error" } }));`,
      [{ statesMode: false }],
    ],
    [
      "a mode added to a shared object",
      `vi.mock("@/gato.config", () => ({ default: Object.assign(settings, { security: { requestTenantGuard: "error" } }) }));`,
      [{ statesMode: true }],
    ],
    [
      "a mode that does not exist",
      `vi.mock("@/gato.config", () => ({ default: { security: { requestTenantGuard: "strict" } } }));`,
      [{ statesMode: false }],
    ],
    [
      "a replacement without a factory",
      `vi.mock("@/gato.config");`,
      [{ statesMode: false }],
    ],
    [
      "a relative path and doMock",
      `vi.doMock("../../gato.config", () => ({ default: {} }));`,
      [{ statesMode: false }],
    ],
    [
      "an import expression",
      `vi.mock(import("@/gato.config"), () => ({ default: {} }));`,
      [{ statesMode: false }],
    ],
    [
      "one of two replacements without the mode",
      `vi.mock("@/gato.config", () => ({ default: { security: { requestTenantGuard: "error" } } }));
       vi.doMock("@/gato.config", () => ({ default: {} }));`,
      [{ statesMode: true }, { statesMode: false }],
    ],
    [
      "the mode error",
      `vi.mock("@/gato.config", async () => ({ default: { ...F, security: { requestTenantGuard: "error" } } }));`,
      [{ statesMode: true }],
    ],
    [
      "the mode warn, stated on purpose",
      `vi.mock("@/gato.config", () => ({ default: { security: { requestTenantGuard: "warn" } } }));`,
      [{ statesMode: true }],
    ],
    [
      "a mock of another module",
      `vi.mock("@/shared/lib/modules/gato-config", () => ({}));`,
      [],
    ],
  ])("reads %s", (_label, source, expected) => {
    expect(configReplacements(source)).toEqual(expected);
  });
});
