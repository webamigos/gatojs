// @vitest-environment node
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { readSourceMap } from "../../../src/__tests__/architecture/source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const DIRECT_READERS = [
  "src/app/[locale]/accept-invitation/[id]/page.tsx",
  "src/features/auth/services/commands/change-password-command.ts",
  "src/features/organizations/services/commands/accept-invitation-command.ts",
  "src/shared/lib/auth/api-org-context.ts",
  "src/shared/lib/auth/request-auth.ts",
];

const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.tsx?$|^src\/test\//;

function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
    ? node.argumentExpression.text
    : undefined;
}

function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node)
    ? unwrapped(node.expression)
    : node;
}

function isAuthApi(node: ts.Expression): boolean {
  const target = unwrapped(node);
  return ts.isIdentifier(target)
    ? target.text === "api"
    : memberName(target) === "api";
}

function readsMember(node: ts.Node): boolean {
  return (
    (ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)) &&
    memberName(node) === "getSession" &&
    isAuthApi(node.expression)
  );
}

function destructuresMember(node: ts.Node): boolean {
  return (
    ts.isVariableDeclaration(node) &&
    ts.isObjectBindingPattern(node.name) &&
    node.initializer !== undefined &&
    isAuthApi(node.initializer) &&
    node.name.elements.some(
      (element) =>
        (element.propertyName ?? element.name).getText() === "getSession",
    )
  );
}

function readsSessionDirectly(file: string, source: string): boolean {
  const visit = (node: ts.Node): boolean =>
    readsMember(node) ||
    destructuresMember(node) ||
    (ts.forEachChild(node, visit) ?? false);
  return visit(
    ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    ),
  );
}

function directReaders(sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(
      ([file, source]) =>
        source.includes("getSession") &&
        !TEST_FILE.test(file) &&
        readsSessionDirectly(file, source),
    )
    .map(([file]) => file)
    .sort();
}

function unlistedReaders(sources: ReadonlyMap<string, string>): string[] {
  return directReaders(sources).filter(
    (file) => !DIRECT_READERS.includes(file),
  );
}

const sources = readSourceMap(repoRoot, ["src", "packages", "scripts"]);

describe("the session is read through readAuthoritativeSession()", () => {
  it("by every file outside the list of direct readers", () => {
    expect(unlistedReaders(sources)).toEqual([]);
  });

  it("and every file on the list still reads it directly", () => {
    const readers = directReaders(sources);

    expect(DIRECT_READERS.filter((file) => !readers.includes(file))).toEqual(
      [],
    );
  });

  it("a new file with a direct read is reported by name", () => {
    const withNewReader = new Map([
      ...sources,
      [
        "src/features/teams/services/queries/team-query.ts",
        'import { auth } from "@/shared/lib/auth";\nexport async function getTeamQuery() {\n  return auth.api.getSession({ headers: await headers() });\n}\n',
      ],
    ]);

    expect(unlistedReaders(withNewReader)).toContain(
      "src/features/teams/services/queries/team-query.ts",
    );
  });
});

describe("the detector of direct reads", () => {
  it.each([
    ["a call", "await auth.api.getSession({ headers });"],
    [
      "a call split over lines",
      "await auth\n  .api\n  .getSession({\n headers });",
    ],
    [
      "an uncached call",
      "await auth.api.getSession({ headers, query: { disableCookieCache: true } });",
    ],
    ["an optional call", "await auth.api?.getSession?.({ headers });"],
    ["a bracket access", 'await auth.api["getSession"]({ headers });'],
    [
      "a renamed import of auth",
      'import { auth as server } from "@/shared/lib/auth";\nawait server.api.getSession({ headers });',
    ],
    [
      "a dynamic import",
      'await (await import("@/shared/lib/auth")).auth.api.getSession({ headers });',
    ],
    [
      "a type assertion",
      "const session = (auth.api as Api).getSession({ headers });",
    ],
    [
      "a destructured method",
      "const { getSession } = auth.api;\nawait getSession({ headers });",
    ],
    [
      "a renamed destructured method",
      "const { getSession: read } = auth.api;\nawait read({ headers });",
    ],
    [
      "a destructured api",
      "const { api } = auth;\nawait api.getSession({ headers });",
    ],
    [
      "a reference passed on",
      "export const read = cache(auth.api.getSession);",
    ],
  ])("reports %s", (_label, source) => {
    expect(
      directReaders(new Map([["src/features/teams/read.ts", source]])),
    ).toEqual(["src/features/teams/read.ts"]);
  });

  it("reports a read in a tsx page", () => {
    expect(
      directReaders(
        new Map([
          [
            "src/app/[locale]/(app)/teams/page.tsx",
            "export default async function Page() {\n  const session = await auth.api.getSession({ headers });\n  return <p>{session?.user.name}</p>;\n}\n",
          ],
        ]),
      ),
    ).toEqual(["src/app/[locale]/(app)/teams/page.tsx"]);
  });

  it.each([
    ["the shared reader", "await readAuthoritativeSession();"],
    ["the browser client", "await authClient.getSession();"],
    ["a plugin reading its own request", "await getSessionFromCtx(ctx);"],
    ["another auth.api method", "await auth.api.listSessions({ headers });"],
    [
      "a type",
      'type Session = Awaited<ReturnType<typeof import("@/shared/lib/auth").auth.api.getSession>>;',
    ],
    ["a text", 'const note = "auth.api.getSession()";'],
  ])("accepts %s", (_label, source) => {
    expect(
      directReaders(new Map([["src/features/teams/read.ts", source]])),
    ).toEqual([]);
  });

  it.each([
    "src/features/teams/__tests__/read.ts",
    "src/features/teams/read.test.ts",
    "src/test/integration/session.ts",
  ])("ignores the test file %s", (file) => {
    expect(
      directReaders(
        new Map([[file, "await auth.api.getSession({ headers });"]]),
      ),
    ).toEqual([]);
  });
});
