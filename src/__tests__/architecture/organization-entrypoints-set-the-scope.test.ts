// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findUnscopedEntrypoints } from "../../../scripts/lib/architecture/organization-entrypoints";
import { readTenantGuardExceptions } from "../../../scripts/lib/architecture/tenant-guard-exceptions";
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const PROJECT_FILE = path.join(repoRoot, "tenant-guard.project.json");

const ROUTE = "src/app/api/x/route.ts";
const ACTIONS = "src/features/x/a.ts";
const SERVICE = "src/features/x/services/service.ts";
const PAGE = "src/app/[locale]/(app)/x/page.tsx";

const ROUTE_GET_REPORTED =
  "src/app/api/x/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.";
const LIST_REPORTED =
  "src/features/x/a.ts#list takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.";
const LOAD_OLDER_REPORTED =
  "src/app/[locale]/(app)/x/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.";

const lines = (...rows: string[]) => rows.join("\n");

const IMPORT_CONTEXT =
  'import { getOrgContext } from "@/shared/lib/auth/org-context";';
const IMPORT_PRISMA = 'import { prisma } from "@/shared/lib/prisma";';
const IMPORT_SCOPE =
  'import { runInRequestOrganization } from "@/shared/lib/tenant-scope";';
const IMPORT_COMMAND =
  'import { runCommand } from "@/shared/lib/commands/run-command";';

const UNSCOPED_BODY = lines(
  "  const { organizationId } = await getOrgContext();",
  "  return Response.json(await prisma.member.count({ where: { organizationId } }));",
);
const SCOPED_BODY = lines(
  "  const context = await getOrgContext();",
  "  return runInRequestOrganization(context, async () =>",
  "    Response.json(await prisma.member.count({ where: { organizationId: context.organizationId } })),",
  "  );",
);
const IMPORTS = lines(IMPORT_CONTEXT, IMPORT_PRISMA, IMPORT_SCOPE);

const UNSCOPED_ROUTE = lines(
  IMPORTS,
  "export async function GET() {",
  UNSCOPED_BODY,
  "}",
);
const SCOPED_ROUTE = lines(
  IMPORTS,
  "export async function GET() {",
  SCOPED_BODY,
  "}",
);

function check(
  files: Record<string, string>,
  exceptions: Record<string, string> = {},
): string[] {
  return findUnscopedEntrypoints({
    files: new Map(Object.entries(files)),
    exceptions: new Map(Object.entries(exceptions)),
  });
}

describe("a route handler", () => {
  it("that takes a context and queries without a wrapper is reported", () => {
    expect(check({ [ROUTE]: UNSCOPED_ROUTE })).toEqual([ROUTE_GET_REPORTED]);
  });

  it("that runs its work in runInRequestOrganization passes", () => {
    expect(check({ [ROUTE]: SCOPED_ROUTE })).toEqual([]);
  });

  it.each([
    ["getOrgContext", "@/shared/lib/auth/org-context"],
    ["resolveOrgContext", "@/shared/lib/auth/require-module-access"],
    ["requireModuleAccess", "@/shared/lib/auth/require-module-access"],
    ["checkModuleAccess", "@/shared/lib/auth/require-module-access"],
    ["requirePermission", "@/shared/lib/auth/require-permission"],
    ["checkPermission", "@/shared/lib/auth/require-permission"],
    ["authenticateApiKey", "@/features/api-keys/services/authenticate-api-key"],
    ["checkApiKey", "@/features/api-keys/services/authenticate-api-key"],
  ])("that takes its context from %s is reported", (name, source) => {
    expect(
      check({
        [ROUTE]: lines(
          `import { ${name} } from "${source}";`,
          "export async function GET() {",
          `  return Response.json(await ${name}("x"));`,
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it.each([
    [
      "outside the scope is reported",
      "  return Response.json(await prisma.member.count({ where: { organizationId } }));",
      [ROUTE_GET_REPORTED],
    ],
    [
      "inside the scope passes",
      "  return runInRequestOrganization({ organizationId }, async () => Response.json(await prisma.member.count({ where: { organizationId } })));",
      [],
    ],
  ])("that calls checkApiKey and queries %s", (_name, query, expected) => {
    expect(
      check({
        [ROUTE]: lines(
          'import { checkApiKey } from "@/features/api-keys/services/authenticate-api-key";',
          IMPORT_PRISMA,
          IMPORT_SCOPE,
          "export async function GET(request: Request) {",
          '  const { credential } = await checkApiKey(request, "x:read");',
          "  const { organizationId } = credential!;",
          query,
          "}",
        ),
      }),
    ).toEqual(expected);
  });

  it("that takes its context through an import alias is reported", () => {
    expect(
      check({
        [ROUTE]: lines(
          'import { getOrgContext as readContext } from "@/shared/lib/auth/org-context";',
          "export async function GET() {",
          "  return Response.json(await readContext());",
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it.each([
    [
      "an arrow function",
      lines(IMPORTS, "export const GET = async () => {", UNSCOPED_BODY, "};"),
    ],
    [
      "a function behind an export list",
      lines(
        IMPORTS,
        "async function GET() {",
        UNSCOPED_BODY,
        "}",
        "export { GET };",
      ),
    ],
    [
      "a renamed function behind an export list",
      lines(
        IMPORTS,
        "async function handle() {",
        UNSCOPED_BODY,
        "}",
        "export { handle as GET };",
      ),
    ],
    [
      "a function given to another function",
      lines(
        IMPORTS,
        "export const GET = withLogging(async () => {",
        UNSCOPED_BODY,
        "});",
      ),
    ],
  ])("written as %s is reported", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([ROUTE_GET_REPORTED]);
  });

  it("with a wrapped POST and an unwrapped GET is reported for GET only", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORTS,
          "export async function POST() {",
          SCOPED_BODY,
          "}",
          "export async function GET() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("that only names the wrapper in an import and a comment is reported", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORTS,
          "// runInRequestOrganization(context, fn)",
          "export async function GET() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("that names getOrgContext only in a comment and a string passes", () => {
    expect(
      check({
        [ROUTE]: lines(
          "// getOrgContext() is not used here",
          "export async function GET() {",
          '  return new Response("getOrgContext()");',
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("that imports getOrgContext only as a type passes", () => {
    expect(
      check({
        [ROUTE]: lines(
          'import type { getOrgContext } from "@/shared/lib/auth/org-context";',
          "type Context = Awaited<ReturnType<typeof getOrgContext>>;",
          "export async function GET() {",
          "  const context: Context | null = null;",
          "  return Response.json(context);",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("is judged by its methods, not by the other exports of the file", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORTS,
          'export const runtime = "nodejs";',
          "export async function readCount() {",
          UNSCOPED_BODY,
          "}",
          'export async function GET() { return new Response("ok"); }',
        ),
      }),
    ).toEqual([]);
  });
});

describe("a route whose service takes the context", () => {
  const UNSCOPED_SERVICE = lines(
    'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    IMPORT_PRISMA,
    IMPORT_SCOPE,
    "export async function readThing() {",
    '  const { organizationId } = await requireModuleAccess("x");',
    "  return prisma.member.count({ where: { organizationId } });",
    "}",
  );
  const SCOPED_SERVICE = lines(
    'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    IMPORT_PRISMA,
    IMPORT_SCOPE,
    "export async function readThing() {",
    '  const context = await requireModuleAccess("x");',
    "  return runInRequestOrganization(context, () =>",
    "    prisma.member.count({ where: { organizationId: context.organizationId } }),",
    "  );",
    "}",
  );
  const routeImporting = (specifier: string) =>
    lines(
      `import { readThing } from "${specifier}";`,
      "export async function GET() {",
      "  return Response.json(await readThing());",
      "}",
    );

  it.each([
    ["the alias", "@/features/x/services/service"],
    ["a relative path", "../../../features/x/services/service"],
  ])(
    "is reported by the route's path and method through %s",
    (_name, specifier) => {
      expect(
        check({
          [ROUTE]: routeImporting(specifier),
          [SERVICE]: UNSCOPED_SERVICE,
        }),
      ).toEqual([ROUTE_GET_REPORTED]);
    },
  );

  it("passes with the wrapper in the service", () => {
    expect(
      check({
        [ROUTE]: routeImporting("@/features/x/services/service"),
        [SERVICE]: SCOPED_SERVICE,
      }),
    ).toEqual([]);
  });

  it("is reported when the context is taken two files away", () => {
    expect(
      check({
        [ROUTE]: routeImporting("@/features/x/services/outer"),
        "src/features/x/services/outer.ts": lines(
          'import { readThing as readInner } from "./service";',
          "export const readThing = async () => readInner();",
        ),
        [SERVICE]: UNSCOPED_SERVICE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("is reported through a file that re-exports the service", () => {
    expect(
      check({
        [ROUTE]: routeImporting("@/features/x/api"),
        "src/features/x/api.ts":
          'export { readThing } from "./services/service";',
        [SERVICE]: UNSCOPED_SERVICE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("is reported through an index file", () => {
    expect(
      check({
        [ROUTE]: routeImporting("@/features/x/services"),
        "src/features/x/services/index.ts": UNSCOPED_SERVICE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("is reported through a helper next to the route", () => {
    expect(
      check({
        [ROUTE]: routeImporting("./helper"),
        "src/app/api/x/helper.ts": UNSCOPED_SERVICE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("is reported when the service is passed on instead of called", () => {
    expect(
      check({
        [ROUTE]: lines(
          'import { readThing } from "@/features/x/services/service";',
          "export async function GET() {",
          '  return Response.json(await Promise.all(["a"].map(readThing)));',
          "}",
        ),
        [SERVICE]: UNSCOPED_SERVICE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("passes when it imports only a type of that service", () => {
    expect(
      check({
        [ROUTE]: lines(
          'import type { readThing } from "@/features/x/services/service";',
          "export type Thing = Awaited<ReturnType<typeof readThing>>;",
          'export async function GET() { return new Response("ok"); }',
        ),
        [SERVICE]: UNSCOPED_SERVICE,
      }),
    ).toEqual([]);
  });

  it("is reported once when two services import each other", () => {
    expect(
      check({
        [ROUTE]: routeImporting("@/features/x/services/service"),
        [SERVICE]: lines(
          'import { again } from "./other";',
          "export async function readThing() { return again(); }",
        ),
        "src/features/x/services/other.ts": lines(
          IMPORT_CONTEXT,
          'import { readThing } from "./service";',
          "export async function again(): Promise<unknown> {",
          "  await getOrgContext();",
          "  return readThing();",
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });
});

describe('a file with "use server"', () => {
  const SAVE = lines(
    "export async function save(input: unknown) {",
    "  return runCommand(command, input);",
    "}",
  );

  it("passes when its action is a command", () => {
    expect(
      check({ [ACTIONS]: lines('"use server";', IMPORT_COMMAND, SAVE) }),
    ).toEqual([]);
  });

  it("is reported only for the export without a wrapper", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORT_COMMAND,
          IMPORTS,
          SAVE,
          "export async function list() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });

  it("is reported when the export takes the context through a local helper", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORT_COMMAND,
          IMPORTS,
          SAVE,
          "async function currentOrganization() {",
          "  return (await getOrgContext()).organizationId;",
          "}",
          "export async function list() {",
          "  const organizationId = await currentOrganization();",
          "  return prisma.member.count({ where: { organizationId } });",
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });

  it("is reported when only the other function of the shared service calls the wrapper", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          'import { saveThing, listThings } from "./services/service";',
          "export async function save() { return saveThing(); }",
          "export async function list() { return listThings(); }",
        ),
        [SERVICE]: lines(
          IMPORTS,
          "export async function saveThing() {",
          SCOPED_BODY,
          "}",
          "export async function listThings() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });

  it("without the directive is not an entry point", () => {
    expect(
      check({
        "src/features/x/services/queries/list-query.ts": lines(
          IMPORTS,
          "export async function listQuery() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("does not report a function that is not exported", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORT_COMMAND,
          IMPORTS,
          SAVE,
          "async function list() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("a helper outside the features", () => {
  const APP_ACTIONS = "src/app/[locale]/(app)/x/actions.ts";
  const UNSCOPED_LIST = lines(
    IMPORTS,
    "export async function listThings() {",
    UNSCOPED_BODY,
    "}",
  );
  const SCOPED_LIST = lines(
    IMPORTS,
    "export async function listThings() {",
    SCOPED_BODY,
    "}",
  );
  const actionImporting = (specifier: string) =>
    lines(
      '"use server";',
      `import { listThings } from "${specifier}";`,
      "export async function list() { return listThings(); }",
    );
  const APP_LIST_REPORTED =
    "src/app/[locale]/(app)/x/actions.ts#list takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.";

  it.each([
    ["next to the action", "./queries", "src/app/[locale]/(app)/x/queries.ts"],
    [
      "in src/shared",
      "@/shared/lib/current-things",
      "src/shared/lib/current-things.ts",
    ],
  ])("%s is followed for the context", (_name, specifier, helper) => {
    expect(
      check({
        [APP_ACTIONS]: actionImporting(specifier),
        [helper]: UNSCOPED_LIST,
      }),
    ).toEqual([APP_LIST_REPORTED]);
  });

  it.each([
    ["next to the action", "./save", "src/app/[locale]/(app)/x/save.ts"],
    ["in src/shared", "@/shared/lib/scoped", "src/shared/lib/scoped.ts"],
  ])("%s is followed for the wrapper", (_name, specifier, helper) => {
    expect(
      check({
        [APP_ACTIONS]: lines(
          '"use server";',
          IMPORT_CONTEXT,
          `import { countIn } from "${specifier}";`,
          "export async function list() { return countIn(await getOrgContext()); }",
        ),
        [helper]: lines(
          IMPORT_PRISMA,
          IMPORT_SCOPE,
          "export function countIn(context: OrgContext) {",
          "  return runInRequestOrganization(context, () =>",
          "    prisma.member.count({ where: { organizationId: context.organizationId } }),",
          "  );",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("is followed from an inline action", () => {
    expect(
      check({
        [PAGE]: lines(
          'import { listThings } from "./queries";',
          "export default function Page() {",
          "  async function loadOlder() {",
          '    "use server";',
          "    return listThings();",
          "  }",
          "  return <List loadOlder={loadOlder} />;",
          "}",
        ),
        "src/app/[locale]/(app)/x/queries.ts": UNSCOPED_LIST,
      }),
    ).toEqual([LOAD_OLDER_REPORTED]);
  });

  it("is followed from a route outside src/app/api", () => {
    expect(
      check({
        "src/app/(app)/export/route.ts": lines(
          'import { listThings } from "./helper";',
          "export async function GET() { return Response.json(await listThings()); }",
        ),
        "src/app/(app)/export/helper.ts": UNSCOPED_LIST,
      }),
    ).toEqual([
      "src/app/(app)/export/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });

  const routeWithOrganization = lines(
    'import { withOrganization } from "@/shared/lib/with-organization";',
    "export const GET = withOrganization(async () => new Response());",
  );

  it.each([
    [
      "is reported when it only takes the context",
      "    return handler(await getOrgContext());",
      [ROUTE_GET_REPORTED],
    ],
    [
      "passes when it also opens the scope",
      "    const context = await getOrgContext();\n    return runInRequestOrganization(context, () => handler(context));",
      [],
    ],
  ])("around a route handler %s", (_name, body, expected) => {
    expect(
      check({
        [ROUTE]: routeWithOrganization,
        "src/shared/lib/with-organization.ts": lines(
          IMPORT_CONTEXT,
          IMPORT_SCOPE,
          "export function withOrganization(handler: Handler) {",
          "  return async () => {",
          body,
          "  };",
          "}",
        ),
      }),
    ).toEqual(expected);
  });

  it("passes when it reads no organization context", () => {
    expect(
      check({
        [APP_ACTIONS]: actionImporting("@/shared/lib/things"),
        "src/shared/lib/things.ts":
          "export const listThings = async () => prisma.plan.findMany();",
      }),
    ).toEqual([]);
  });

  it("passes with the wrapper in the helper that takes the context", () => {
    expect(
      check({
        [APP_ACTIONS]: actionImporting("./queries"),
        "src/app/[locale]/(app)/x/queries.ts": SCOPED_LIST,
      }),
    ).toEqual([]);
  });

  it("that is itself the source of the context is not read: a scope inside it covers nothing", () => {
    expect(
      check({
        [ROUTE]: UNSCOPED_ROUTE,
        "src/shared/lib/auth/org-context.ts": lines(
          IMPORT_SCOPE,
          "export async function getOrgContext() {",
          "  return runInRequestOrganization(await readSession(), readMember);",
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("that is the command runner is not read: the context it takes is its own", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORT_COMMAND,
          "export async function save(input: unknown) { return runCommand(command, input); }",
        ),
        "src/shared/lib/commands/run-command.ts": lines(
          IMPORT_CONTEXT,
          "export async function runCommand(command: Command, input: unknown) {",
          "  return command.run(input, await getOrgContext());",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it.each([
    ["an import", 'import { auth } from "@/shared/lib/auth";', ""],
    [
      "a dynamic import",
      "",
      '  const { auth } = await import("@/shared/lib/auth");',
    ],
  ])(
    "that reads the session through %s of the auth setup gets no scope from a hook of that setup",
    (_name, atTop, inBody) => {
      expect(
        check({
          [ROUTE]: lines(
            'import { readContext } from "@/features/x/services/service";',
            "export async function GET() { return Response.json(await readContext()); }",
          ),
          [SERVICE]: lines(
            IMPORT_CONTEXT,
            atTop,
            "export async function readContext() {",
            inBody,
            "  const session = await auth.api.getSession();",
            "  return session ? getOrgContext() : null;",
            "}",
          ),
          "src/shared/lib/auth/index.ts": lines(
            IMPORT_SCOPE,
            "export const auth = betterAuth({",
            "  after: (session) => runInRequestOrganization(session, async () => record(session)),",
            "});",
          ),
        }),
      ).toEqual([ROUTE_GET_REPORTED]);
    },
  );

  it("named runCommand in a feature is not the command runner", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          'import { runCommand } from "./services/run-command";',
          IMPORT_CONTEXT,
          "export async function list() { return runCommand(await getOrgContext()); }",
        ),
        "src/features/x/services/run-command.ts": lines(
          IMPORT_PRISMA,
          "export async function runCommand({ organizationId }: OrgContext) {",
          "  return prisma.member.count({ where: { organizationId } });",
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });
});

describe("runForOrganization, which scopes only its callback", () => {
  const TENANT_SCOPE_FILES = {
    "src/shared/lib/tenant-scope/index.ts": lines(
      'export { runForOrganization } from "./run-for-organization";',
      'export { runInRequestOrganization } from "./request-organization";',
    ),
    "src/shared/lib/tenant-scope/run-for-organization.ts": lines(
      'import { runInRequestOrganization } from "./request-organization";',
      "export async function runForOrganization(organizationId, reason, fn) {",
      "  return runInRequestOrganization({ organizationId }, fn);",
      "}",
    ),
  };
  const IMPORT_FOR_ORGANIZATION =
    'import { runForOrganization } from "@/shared/lib/tenant-scope";';
  const FOR_ORGANIZATION =
    '  await runForOrganization(invitation.organizationId, "x: announce", () => announce());';
  const route = (imports: string, ...body: string[]) => ({
    ...TENANT_SCOPE_FILES,
    [ROUTE]: lines(
      IMPORT_CONTEXT,
      IMPORT_PRISMA,
      imports,
      "export async function GET() {",
      "  const context = await getOrgContext();",
      ...body,
      "}",
    ),
  });

  it.each([
    ["the index", "@/shared/lib/tenant-scope"],
    [
      "the file that defines it",
      "@/shared/lib/tenant-scope/run-for-organization",
    ],
  ])(
    "is no scope for an entry point that imports it from %s",
    (_name, source) => {
      expect(
        check(
          route(
            `import { runForOrganization } from "${source}";`,
            FOR_ORGANIZATION,
            "  return Response.json(context.organizationId);",
          ),
        ),
      ).toEqual([ROUTE_GET_REPORTED]);
    },
  );

  it("does not report an entry point that also calls runInRequestOrganization", () => {
    expect(
      check(
        route(
          lines(IMPORT_FOR_ORGANIZATION, IMPORT_SCOPE),
          FOR_ORGANIZATION,
          "  return runInRequestOrganization(context, async () => Response.json({}));",
        ),
      ),
    ).toEqual([]);
  });

  it("does not report an entry point that also calls a command", () => {
    expect(
      check(
        route(
          lines(IMPORT_FOR_ORGANIZATION, IMPORT_COMMAND),
          FOR_ORGANIZATION,
          "  return Response.json(await runCommand(command, {}));",
        ),
      ),
    ).toEqual([]);
  });

  it("is told apart from a function of a feature with the same name", () => {
    expect(
      check({
        ...route(
          'import { runForOrganization } from "@/features/x/services/service";',
          "  return runForOrganization(context, async () => Response.json({}));",
        ),
        [SERVICE]: lines(
          IMPORT_SCOPE,
          "export async function runForOrganization(context, fn) {",
          "  return runInRequestOrganization(context, fn);",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("apiKeyRoute, which runs its handler in the organization of the key", () => {
  const IMPORT_ROUTE =
    'import { apiKeyRoute } from "@/features/api-keys/services/api-key-route";';
  const OPTIONS =
    '{ module: "billing", scope: "billing:read", operation: "invoices.list" }';
  const wrappedGet = (wrapper: string) =>
    lines(
      `export const GET = ${wrapper}(${OPTIONS}, async () => {`,
      UNSCOPED_BODY,
      "});",
    );

  it.each([
    [
      "that queries with the context of the key",
      lines(
        IMPORT_ROUTE,
        IMPORT_PRISMA,
        `export const GET = apiKeyRoute(${OPTIONS}, async ({ context: { organizationId } }) =>`,
        "  Response.json(await prisma.member.count({ where: { organizationId } })),",
        ");",
      ),
    ],
    [
      "whose handler takes a context of its own",
      lines(IMPORTS, IMPORT_ROUTE, wrappedGet("apiKeyRoute")),
    ],
    [
      "under an import alias",
      lines(
        IMPORTS,
        'import { apiKeyRoute as route } from "@/features/api-keys/services/api-key-route";',
        wrappedGet("route"),
      ),
    ],
  ])("passes a route %s", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([]);
  });

  it.each([
    [
      "from another path",
      lines(
        IMPORTS,
        'import { apiKeyRoute } from "@/features/billing/services/api-key-route";',
        wrappedGet("apiKeyRoute"),
      ),
    ],
    [
      "that is a local function",
      lines(
        IMPORTS,
        "const apiKeyRoute = (_options: unknown, handler: () => Promise<Response>) => handler;",
        wrappedGet("apiKeyRoute"),
      ),
    ],
    [
      "replaced by another export of its module",
      lines(
        IMPORTS,
        'import { withoutChecks } from "@/features/api-keys/services/api-key-route";',
        wrappedGet("withoutChecks"),
      ),
    ],
    [
      "that is named but not called",
      lines(
        IMPORTS,
        IMPORT_ROUTE,
        "export const GET = withLogging(apiKeyRoute, async () => {",
        UNSCOPED_BODY,
        "});",
      ),
    ],
  ])("covers nothing with an apiKeyRoute %s", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([ROUTE_GET_REPORTED]);
  });

  it("covers one method, not the whole route", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORTS,
          IMPORT_ROUTE,
          `export const POST = apiKeyRoute(${OPTIONS}, async () => new Response("ok"));`,
          "export async function GET() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });
});

describe("a barrel that exports a whole module under one name", () => {
  const BARREL = "src/features/x/barrel.ts";
  const ACCESS_ROUTE = lines(
    'import { access } from "@/features/x/barrel";',
    "export async function GET() {",
    "  return Response.json(await access.getOrgContext());",
    "}",
  );

  it("gives the route its context: without a wrapper it is reported", () => {
    expect(
      check({
        [BARREL]: 'export * as access from "@/shared/lib/auth/org-context";',
        [ROUTE]: ACCESS_ROUTE,
      }),
    ).toEqual([ROUTE_GET_REPORTED]);
  });

  it("adds nothing when it exports only the types", () => {
    expect(
      check({
        [BARREL]:
          'export type * as access from "@/shared/lib/auth/org-context";',
        [ROUTE]: ACCESS_ROUTE,
      }),
    ).toEqual([]);
  });

  it("gives the route its wrapper", () => {
    expect(
      check({
        [BARREL]: 'export * as scope from "@/shared/lib/tenant-scope";',
        [ROUTE]: lines(
          IMPORT_CONTEXT,
          'import { scope } from "@/features/x/barrel";',
          "export async function GET() {",
          "  const context = await getOrgContext();",
          "  return scope.runInRequestOrganization(context, async () => Response.json({}));",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("the wrapper from a destructured dynamic import", () => {
  const route = (...body: string[]) =>
    lines(
      IMPORT_CONTEXT,
      "export async function GET() {",
      "  const context = await getOrgContext();",
      ...body,
      "}",
    );

  it.each([
    [
      "under its own name",
      '  const { runInRequestOrganization } = await import("@/shared/lib/tenant-scope");',
      "  return runInRequestOrganization(context, async () => Response.json({}));",
    ],
    [
      "under another name",
      '  const { runInRequestOrganization: run } = await import("@/shared/lib/tenant-scope");',
      "  return run(context, async () => Response.json({}));",
    ],
  ])("%s passes", (_name, ...body) => {
    expect(check({ [ROUTE]: route(...body) })).toEqual([]);
  });

  it.each([
    [
      "that is not called",
      '  const { runInRequestOrganization } = await import("@/shared/lib/tenant-scope");',
      "  return Response.json(context);",
    ],
    [
      "next to another function that is called",
      '  const { runInRequestOrganization, isTenantScoped } = await import("@/shared/lib/tenant-scope");',
      '  return Response.json(isTenantScoped("Member"));',
    ],
    [
      "of another module",
      '  const { runInRequestOrganization } = await import("some-package");',
      "  return runInRequestOrganization(context, async () => Response.json({}));",
    ],
  ])("%s is reported", (_name, ...body) => {
    expect(check({ [ROUTE]: route(...body) })).toEqual([ROUTE_GET_REPORTED]);
  });
});

describe("the ways to reach a service", () => {
  const files = (action: string, service = SERVICE) => ({
    [ACTIONS]: lines('"use server";', action),
    [service]: lines(
      IMPORTS,
      "export async function listThings() {",
      UNSCOPED_BODY,
      "}",
      "export async function saveThing() {",
      SCOPED_BODY,
      "}",
    ),
    "src/features/x/barrel.ts": 'export * from "./services/service";',
    "src/features/x/default.ts": lines(
      IMPORTS,
      "export default async function listThings() {",
      UNSCOPED_BODY,
      "}",
    ),
    "src/features/x/anonymous.ts": lines(
      IMPORTS,
      'function label() { return "things"; }',
      "export default async function () {",
      UNSCOPED_BODY,
      "}",
    ),
    "src/features/x/things.ts": lines(
      IMPORTS,
      'export * as service from "./services/service";',
      'export const label = "things";',
      "export const things = {",
      "  list: async () => {",
      UNSCOPED_BODY,
      "  },",
      "};",
    ),
    "src/features/x/overloaded.ts": lines(
      IMPORTS,
      "export function listThings(): Promise<Response>;",
      "export function listThings(id: string): Promise<Response>;",
      "export async function listThings() {",
      UNSCOPED_BODY,
      "}",
    ),
  });

  it.each([
    [
      "a destructured dynamic import",
      'export async function list() { const { listThings } = await import("./services/service"); return listThings(); }',
    ],
    [
      "a dynamic import kept whole",
      'export async function list() { const service = await import("./services/service"); return service.listThings(); }',
    ],
    [
      "an import of the whole module",
      'import * as service from "./services/service";\nexport async function list() { return service.listThings(); }',
    ],
    [
      "a barrel that exports everything",
      'import { listThings } from "./barrel";\nexport async function list() { return listThings(); }',
    ],
    [
      "a default export",
      'import listThings from "./default";\nexport async function list() { return listThings(); }',
    ],
    [
      "a default export without a name, after another function",
      'import listThings from "./anonymous";\nexport async function list() { return listThings(); }',
    ],
    [
      "an object of functions",
      'import { things } from "./things";\nexport async function list() { return things.list(); }',
    ],
    [
      "a default value of a parameter",
      'import { listThings } from "./services/service";\nexport async function list({ load = listThings }: Options) { return load(); }',
    ],
    [
      "an overloaded function",
      'import { listThings } from "./overloaded";\nexport async function list() { return listThings(); }',
    ],
    [
      "a shorthand property",
      'import { listThings } from "./services/service";\nexport async function list() { return paginate({ listThings }); }',
    ],
  ])("%s is followed", (_name, action) => {
    expect(check(files(action))).toEqual([LIST_REPORTED]);
  });

  it("a service in a .tsx file is followed", () => {
    expect(
      check(
        files(
          'import { listThings } from "./services/service";\nexport async function list() { return listThings(); }',
          "src/features/x/services/service.tsx",
        ),
      ),
    ).toEqual([LIST_REPORTED]);
  });

  it.each([
    [
      "a dynamic import kept whole",
      'export async function list() { const service = await import("./services/service"); return service.saveThing(); }',
    ],
    [
      "an import of the whole module",
      'import * as service from "./services/service";\nexport async function list() { return service.saveThing(); }',
    ],
    [
      "a parameter with the name of the import",
      'import { listThings } from "./services/service";\nexport async function list(listThings: string[]) { return listThings.length; }',
    ],
    [
      "a local variable with the name of the import",
      'import { listThings } from "./services/service";\nexport async function list() { const listThings = 1; return listThings; }',
    ],
    [
      "a property with the name of the import",
      'import { listThings } from "./services/service";\nexport async function list(row: Row) { return { listThings: row.listThings }; }',
    ],
    [
      "a destructured property with the name of the import",
      'import { listThings } from "./services/service";\nexport async function list(row: Row) { const { listThings: count } = row; return count; }',
    ],
    [
      "a constant next to a namespace export",
      'import { label } from "./things";\nexport async function list() { return label; }',
    ],
    [
      "a type of the import",
      'import { listThings } from "./services/service";\nexport async function list() { const rows: Awaited<ReturnType<typeof listThings>> | null = null; return rows; }',
    ],
  ])("%s passes without unscoped work", (_name, action) => {
    expect(check(files(action))).toEqual([]);
  });

  it("an overloaded action is read by its implementation", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORTS,
          "export async function list(): Promise<Response>;",
          "export async function list(id: string): Promise<Response>;",
          "export async function list() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });

  it("a runner that is named but not called opens no scope", () => {
    expect(
      check({
        [ACTIONS]: lines(
          '"use server";',
          IMPORTS,
          IMPORT_COMMAND,
          "export async function list() {",
          "  logger.info(runCommand.name, { runInRequestOrganization });",
          "  logger.info(runCommand);",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([LIST_REPORTED]);
  });
});

describe("an inline server action", () => {
  const page = (...body: string[]) =>
    lines(
      IMPORTS,
      IMPORT_COMMAND,
      "export default async function Page() {",
      ...body,
      "}",
    );

  it("declared as a function in a page is reported by its own name", () => {
    expect(
      check({
        [PAGE]: page(
          "  async function loadOlder() {",
          '    "use server";',
          UNSCOPED_BODY,
          "  }",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([LOAD_OLDER_REPORTED]);
  });

  it("declared as an arrow function is reported by the name of its variable", () => {
    expect(
      check({
        [PAGE]: page(
          "  const loadOlder = async () => {",
          '    "use server";',
          UNSCOPED_BODY,
          "  };",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([LOAD_OLDER_REPORTED]);
  });

  it("without a name is reported by its line", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_CONTEXT,
          "export default function Page() {",
          "  return (",
          "    <form",
          "      action={async () => {",
          '        "use server";',
          "        await getOrgContext();",
          "      }}",
          "    />",
          "  );",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(app)/x/page.tsx#5 takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });

  it("is reported when the query it calls takes the context", () => {
    expect(
      check({
        [PAGE]: lines(
          'import { listThings } from "@/features/x/services/service";',
          "export default async function Page() {",
          "  async function loadOlder() {",
          '    "use server";',
          "    return listThings();",
          "  }",
          "  return <List loadOlder={loadOlder} />;",
          "}",
        ),
        [SERVICE]: lines(
          IMPORTS,
          "export async function listThings() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([LOAD_OLDER_REPORTED]);
  });

  it("is reported although the page around it uses the wrapper", () => {
    expect(
      check({
        [PAGE]: page(
          "  const context = await getOrgContext();",
          "  await runInRequestOrganization(context, async () => undefined);",
          "  async function loadOlder() {",
          '    "use server";',
          UNSCOPED_BODY,
          "  }",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([LOAD_OLDER_REPORTED]);
  });

  it.each([
    ["the wrapper", SCOPED_BODY],
    ["a command", "    return runCommand(command, await getOrgContext());"],
  ])("with %s passes", (_name, body) => {
    expect(
      check({
        [PAGE]: page(
          "  async function loadOlder() {",
          '    "use server";',
          body,
          "  }",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([]);
  });

  it("that uses a value the page has destructured passes: the read ran in the render", () => {
    expect(
      check({
        [PAGE]: page(
          "  const { organizationId } = await getOrgContext();",
          "  async function loadOlder() {",
          '    "use server";',
          "    return organizationId;",
          "  }",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([]);
  });

  it("that uses a value the page has read passes: the read ran in the render", () => {
    expect(
      check({
        [PAGE]: page(
          "  const context = await getOrgContext();",
          "  async function loadOlder() {",
          '    "use server";',
          "    return context.organizationId;",
          "  }",
          "  return <List loadOlder={loadOlder} />;",
        ),
      }),
    ).toEqual([]);
  });

  it("in a component of a feature is reported", () => {
    expect(
      check({
        "src/features/x/components/list.tsx": lines(
          IMPORTS,
          "export function List() {",
          "  async function refresh() {",
          '    "use server";',
          UNSCOPED_BODY,
          "  }",
          "  return <form action={refresh} />;",
          "}",
        ),
      }),
    ).toEqual([
      "src/features/x/components/list.tsx#refresh takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });

  it("in a file of src/shared is reported", () => {
    expect(
      check({
        "src/shared/x.tsx": lines(
          IMPORTS,
          "export function Refresh() {",
          "  async function refresh() {",
          '    "use server";',
          UNSCOPED_BODY,
          "  }",
          "  return <form action={refresh} />;",
          "}",
        ),
      }),
    ).toEqual([
      "src/shared/x.tsx#refresh takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });

  it.each([
    ["an object", "  const actions = {", "  };"],
    ["a class", "  class Actions {", "  }"],
  ])(
    "written as a method of %s is reported by its name",
    (_name, open, close) => {
      expect(
        check({
          [PAGE]: page(
            open,
            "  async loadOlder() {",
            '    "use server";',
            UNSCOPED_BODY,
            "  }",
            close,
            "  return <List />;",
          ),
        }),
      ).toEqual([LOAD_OLDER_REPORTED]);
    },
  );

  it("is what makes a page an entry point: a page without one passes", () => {
    expect(
      check({
        [PAGE]: page(
          "  const { organizationId } = await getOrgContext();",
          "  async function count() {",
          "    return prisma.member.count({ where: { organizationId } });",
          "  }",
          "  return <p>{await count()}</p>;",
        ),
      }),
    ).toEqual([]);
  });

  it('needs "use server" as the directive of the function, not as a later string', () => {
    expect(
      check({
        [PAGE]: page(
          "  async function loadOlder() {",
          "    const { organizationId } = await getOrgContext();",
          '    const label = "use server";',
          "    return [organizationId, label];",
          "  }",
          "  return <p>{await loadOlder()}</p>;",
        ),
      }),
    ).toEqual([]);
  });
});

describe("a file that is not an entry point", () => {
  it.each([
    "src/app/api/x/__tests__/route.ts",
    "src/app/api/x/route.test.ts",
    "src/features/x/actions.test.tsx",
    "src/features/x/__tests__/actions-fixture.ts",
    "src/test/integration/actions.ts",
    "src/generated/actions.ts",
    "src/features/x/actions.generated.ts",
  ])("%s passes", (file) => {
    expect(
      check({
        [file]: lines(
          '"use server";',
          IMPORTS,
          "export async function GET() {",
          UNSCOPED_BODY,
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("an exception for an entry point", () => {
  const KEY = "src/app/api/x/route.ts#GET";
  const STALE =
    'tenant-guard.project.json: entrypoints["src/app/api/x/route.ts#GET"] is stale. Remove the entry.';

  it("with a reason is accepted", () => {
    expect(
      check({ [ROUTE]: UNSCOPED_ROUTE }, { [KEY]: "reads no table" }),
    ).toEqual([]);
  });

  it.each(["", "   "])("with the empty reason %j is refused", (reason) => {
    expect(check({ [ROUTE]: UNSCOPED_ROUTE }, { [KEY]: reason })).toEqual([
      'tenant-guard.project.json: entrypoints["src/app/api/x/route.ts#GET"] needs a reason',
    ]);
  });

  it("for an entry point with a wrapper is stale", () => {
    expect(
      check({ [ROUTE]: SCOPED_ROUTE }, { [KEY]: "reads no table" }),
    ).toEqual([STALE]);
  });

  it("for a file that is gone is stale", () => {
    expect(check({}, { [KEY]: "reads no table" })).toEqual([STALE]);
  });

  it("covers one method, not the whole route", () => {
    expect(
      check(
        {
          [ROUTE]: lines(
            UNSCOPED_ROUTE,
            "export async function POST() {",
            UNSCOPED_BODY,
            "}",
          ),
        },
        { "src/app/api/x/route.ts#POST": "reads no table" },
      ),
    ).toEqual([ROUTE_GET_REPORTED]);
  });
});

describe("tenant-guard.project.json", () => {
  const MALFORMED =
    'tenant-guard.project.json must be JSON like { "entrypoints": { "<path>#<export>": "<reason>" }, "rawSql": { "<path>": "<reason>" } }';

  it("is optional", () => {
    expect(readTenantGuardExceptions(null)).toEqual({
      entrypoints: new Map(),
      rawSql: new Map(),
      problems: [],
    });
  });

  it("gives the exceptions of both checks", () => {
    expect(
      readTenantGuardExceptions(
        '{ "entrypoints": { "src/app/api/x/route.ts#GET": "a" }, "rawSql": { "src/features/x/a.ts": "b" } }',
      ),
    ).toEqual({
      entrypoints: new Map([["src/app/api/x/route.ts#GET", "a"]]),
      rawSql: new Map([["src/features/x/a.ts", "b"]]),
      problems: [],
    });
  });

  it("may hold one section only", () => {
    expect(
      readTenantGuardExceptions('{ "rawSql": { "src/features/x/a.ts": "b" } }'),
    ).toEqual({
      entrypoints: new Map(),
      rawSql: new Map([["src/features/x/a.ts", "b"]]),
      problems: [],
    });
  });

  it.each([
    "{ not json",
    "null",
    "[]",
    '{ "entrypoints": ["src/app/api/x/route.ts#GET"] }',
    '{ "rawSql": { "src/features/x/a.ts": true } }',
    '{ "entryPoints": { "src/app/api/x/route.ts#GET": "a" } }',
  ])("with the content %s grants nothing and says what is wrong", (source) => {
    expect(readTenantGuardExceptions(source)).toEqual({
      entrypoints: new Map(),
      rawSql: new Map(),
      problems: [MALFORMED],
    });
  });
});

describe("this repository", () => {
  it("wraps every entry point that takes an organization context", () => {
    const project = readTenantGuardExceptions(
      fs.existsSync(PROJECT_FILE)
        ? fs.readFileSync(PROJECT_FILE, "utf8")
        : null,
    );

    expect([
      ...project.problems,
      ...findUnscopedEntrypoints({
        files: readSourceMap(repoRoot, ["src"]),
        exceptions: project.entrypoints,
      }),
    ]).toEqual([]);
  });
});
