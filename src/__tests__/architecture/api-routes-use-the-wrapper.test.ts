// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  findUnwrappedApiRoutes,
  readApiRouteExceptions,
} from "../../../scripts/lib/architecture/api-key-routes";
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const PROJECT_FILE = path.join(repoRoot, "api-routes.project.json");
const STATE_FILE = path.join(repoRoot, ".gato/state.json");

const ROUTE = "src/app/api/v1/x/route.ts";
const REPORT = "src/app/api/report/route.ts";
const GET_KEY = "src/app/api/v1/x/route.ts#GET";

const GET_REPORTED =
  "src/app/api/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.";
const POST_REPORTED =
  "src/app/api/v1/x/route.ts#POST does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.";
const OPERATION_REPORTED =
  "src/app/api/v1/x/route.ts#GET needs a string literal as operation";
const AUTHENTICATE_REPORTED =
  "src/app/api/report/route.ts imports authenticateApiKey. Use apiKeyRoute, which also records the call.";
const CHECK_REPORTED =
  "src/app/api/report/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.";
const NEEDS_REASON =
  'api-routes.project.json: withoutApiKeyRoute["src/app/api/v1/x/route.ts#GET"] needs a reason';
const STALE =
  'api-routes.project.json: withoutApiKeyRoute["src/app/api/v1/x/route.ts#GET"] is stale. Remove the entry.';

const lines = (...rows: string[]) => rows.join("\n");

const IMPORT_ROUTE =
  'import { apiKeyRoute } from "@/features/api-keys/services/api-key-route";';
const OPTIONS =
  '{ module: "billing", scope: "billing:read", operation: "invoices.list" }';
const HANDLER = 'async () => new Response("ok")';
const WRAPPED_CALL = `apiKeyRoute(${OPTIONS}, ${HANDLER})`;
const WRAPPED_GET = lines(IMPORT_ROUTE, `export const GET = ${WRAPPED_CALL};`);
const PLAIN_GET = 'export async function GET() { return new Response("ok"); }';
const PLAIN_POST =
  'export async function POST() { return new Response("ok"); }';

const wrappedWith = (options: string) =>
  lines(
    IMPORT_ROUTE,
    `export const GET = apiKeyRoute(${options}, ${HANDLER});`,
  );

function check(
  files: Record<string, string>,
  {
    exceptions = {},
    apiKeysInstalled = true,
  }: {
    exceptions?: Record<string, string>;
    apiKeysInstalled?: boolean;
  } = {},
): string[] {
  return findUnwrappedApiRoutes({
    files: new Map(Object.entries(files)),
    exceptions: new Map(Object.entries(exceptions)),
    apiKeysInstalled,
  });
}

describe("a method of a route under src/app/api/v1/", () => {
  it("that is a plain function is reported", () => {
    expect(check({ [ROUTE]: PLAIN_GET })).toEqual([GET_REPORTED]);
  });

  it("that is wrapped in apiKeyRoute passes", () => {
    expect(check({ [ROUTE]: WRAPPED_GET })).toEqual([]);
  });

  it("is reported alone when the first method is wrapped", () => {
    expect(check({ [ROUTE]: lines(WRAPPED_GET, PLAIN_POST) })).toEqual([
      POST_REPORTED,
    ]);
  });

  it("is reported next to another one", () => {
    expect(check({ [ROUTE]: lines(PLAIN_GET, PLAIN_POST) }).sort()).toEqual([
      GET_REPORTED,
      POST_REPORTED,
    ]);
  });

  it("is reported when it shares its statement with a wrapped one", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORT_ROUTE,
          `export const GET = ${WRAPPED_CALL}, POST = ${HANDLER};`,
        ),
      }),
    ).toEqual([POST_REPORTED]);
  });

  it.each([
    [
      "HEAD",
      "src/app/api/v1/x/route.ts#HEAD does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "PUT",
      "src/app/api/v1/x/route.ts#PUT does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "DELETE",
      "src/app/api/v1/x/route.ts#DELETE does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "PATCH",
      "src/app/api/v1/x/route.ts#PATCH does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "OPTIONS",
      "src/app/api/v1/x/route.ts#OPTIONS does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
  ])("named %s is reported too", (method, message) => {
    expect(check({ [ROUTE]: `export const ${method} = ${HANDLER};` })).toEqual([
      message,
    ]);
  });

  it.each([
    [
      "src/app/api/v1/route.ts",
      "src/app/api/v1/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "src/app/api/v1/x/[id]/lines/route.ts",
      "src/app/api/v1/x/[id]/lines/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "src/app/api/v1/x/route.tsx",
      "src/app/api/v1/x/route.tsx#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
  ])("in %s is reported", (file, message) => {
    expect(check({ [file]: PLAIN_GET })).toEqual([message]);
  });

  it("is reported for each route that forgot the wrapper", () => {
    expect(
      check({
        [ROUTE]: PLAIN_GET,
        "src/app/api/v1/y/route.ts": WRAPPED_GET,
        "src/app/api/v1/z/route.ts": PLAIN_GET,
      }).sort(),
    ).toEqual([
      GET_REPORTED,
      "src/app/api/v1/z/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ]);
  });

  it.each([
    [
      "through an import alias",
      lines(
        'import { apiKeyRoute as route } from "@/features/api-keys/services/api-key-route";',
        `export const GET = route(${OPTIONS}, ${HANDLER});`,
      ),
    ],
    [
      "through a relative path to the same module",
      lines(
        'import { apiKeyRoute } from "../../../../features/api-keys/services/api-key-route";',
        `export const GET = ${WRAPPED_CALL};`,
      ),
    ],
    [
      "as a local constant in an export list",
      lines(IMPORT_ROUTE, `const GET = ${WRAPPED_CALL};`, "export { GET };"),
    ],
    [
      "as a renamed local constant in an export list",
      lines(
        IMPORT_ROUTE,
        `const listInvoices = ${WRAPPED_CALL};`,
        "export { listInvoices as GET };",
      ),
    ],
    [
      "with type arguments",
      lines(
        IMPORT_ROUTE,
        `export const GET = apiKeyRoute<{ id: string }>(${OPTIONS}, ${HANDLER});`,
      ),
    ],
  ])("that is wrapped %s passes", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([]);
  });

  it.each([
    [
      "an apiKeyRoute of another module",
      lines(
        'import { apiKeyRoute } from "@/features/billing/services/api-key-route";',
        `export const GET = ${WRAPPED_CALL};`,
      ),
    ],
    [
      "a local function named apiKeyRoute",
      lines(
        "const apiKeyRoute = (_options: unknown, handler: () => Promise<Response>) => handler;",
        `export const GET = ${WRAPPED_CALL};`,
      ),
    ],
    [
      "another export of the module of apiKeyRoute",
      lines(
        'import { withoutChecks as apiKeyRoute } from "@/features/api-keys/services/api-key-route";',
        `export const GET = ${WRAPPED_CALL};`,
      ),
    ],
    [
      "a function that only receives apiKeyRoute",
      lines(
        IMPORT_ROUTE,
        `export const GET = withLogging(apiKeyRoute, ${OPTIONS}, ${HANDLER});`,
      ),
    ],
    [
      "a function around the wrapped handler",
      lines(IMPORT_ROUTE, `export const GET = withLogging(${WRAPPED_CALL});`),
    ],
    [
      "a handler that calls apiKeyRoute and ignores the result",
      lines(
        IMPORT_ROUTE,
        `export async function GET() { ${WRAPPED_CALL}; return new Response("ok"); }`,
      ),
    ],
    [
      "a comment that mentions the wrapper",
      lines(IMPORT_ROUTE, `// export const GET = ${WRAPPED_CALL};`, PLAIN_GET),
    ],
    [
      "a plain local constant in an export list",
      lines(IMPORT_ROUTE, `const GET = ${HANDLER};`, "export { GET };"),
    ],
    [
      "a plain function renamed in an export list",
      lines(
        IMPORT_ROUTE,
        `const other = ${WRAPPED_CALL};`,
        'async function listInvoices() { return new Response("ok"); }',
        "export { listInvoices as GET };",
      ),
    ],
    [
      "a destructured value",
      lines(IMPORT_ROUTE, "export const { GET } = handlers;"),
    ],
  ])("that is %s is reported", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([GET_REPORTED]);
  });

  it.each([
    ["re-exported", 'export { GET } from "./x";'],
    ["re-exported under another name", 'export { list as GET } from "./x";'],
    [
      "imported and then exported",
      lines('import { GET } from "./x";', "export { GET };"),
    ],
  ])("that is %s from a file is reported", (_name, source) => {
    expect(
      check({
        [ROUTE]: source,
        "src/app/api/v1/x/x.ts": lines(
          WRAPPED_GET,
          `export const list = ${WRAPPED_CALL};`,
        ),
      }),
    ).toEqual([GET_REPORTED]);
  });

  it("that is a whole module exported under its name is reported", () => {
    expect(check({ [ROUTE]: 'export * as GET from "./x";' })).toEqual([
      GET_REPORTED,
    ]);
  });

  it("that is re-exported next to a wrapped local constant of the same name is reported", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORT_ROUTE,
          `const GET = ${WRAPPED_CALL};`,
          'export { GET } from "./x";',
        ),
      }),
    ).toEqual([GET_REPORTED]);
  });

  it("that hides behind export * is reported", () => {
    const problems = check({
      [ROUTE]: 'export * from "./x";',
      "src/app/api/v1/x/x.ts": PLAIN_GET,
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^src\/app\/api\/v1\/x\/route\.ts#(GET|\*) does not use apiKeyRoute, /,
    );
  });
});

describe("a file without a method to wrap", () => {
  it("may export the route settings of Next.js, types and helpers", () => {
    expect(
      check({
        [ROUTE]: lines(
          WRAPPED_GET,
          'export const runtime = "nodejs";',
          "export const maxDuration = 30;",
          "export type Params = { id: string };",
          "export function generateStaticParams() { return []; }",
          "async function POST() { return new Response(); }",
        ),
      }),
    ).toEqual([]);
  });

  it.each([
    'export type { GET } from "./x";',
    'export { type GET } from "./x";',
    'export type * from "./x";',
    'export type * as GET from "./x";',
    lines("type GET = () => Response;", "export type { GET };"),
  ])("may export only a type: %s", (source) => {
    expect(check({ [ROUTE]: source })).toEqual([]);
  });

  it.each([
    "src/app/api/v1/x/handlers.ts",
    "src/app/api/v1/x/my-route.ts",
    "src/app/api/uploads/route.ts",
    "src/app/api/v10/route.ts",
    "src/app/api/v1-status/route.ts",
    "src/app/v1/route.ts",
    "src/features/billing/api/v1/route.ts",
  ])("at %s may export a plain GET", (file) => {
    expect(check({ [file]: PLAIN_GET })).toEqual([]);
  });

  it("may be a session route outside v1", () => {
    expect(
      check({
        "src/app/api/uploads/route.ts": lines(
          'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
          "export async function POST() {",
          '  await requireModuleAccess("uploads");',
          "  return new Response();",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("a file in a route group, which is not part of the address", () => {
  const GROUP_ROUTE = "src/app/api/(public)/v1/x/route.ts";
  const GROUP_KEY = "src/app/api/(public)/v1/x/route.ts#GET";
  const GROUP_REPORTED =
    "src/app/api/(public)/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.";
  const IMPORT_CHECK =
    'import { checkApiKey } from "@/features/api-keys/services/authenticate-api-key";';

  it.each([
    [GROUP_ROUTE, GROUP_REPORTED],
    [
      "src/app/(site)/api/v1/x/route.ts",
      "src/app/(site)/api/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "src/app/(site)/(open)/api/(public)/v1/x/route.ts",
      "src/app/(site)/(open)/api/(public)/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "src/app/api/v1/(billing)/x/route.ts",
      "src/app/api/v1/(billing)/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
  ])(
    "at %s is reported for a plain method by its real path",
    (file, message) => {
      expect(check({ [file]: PLAIN_GET })).toEqual([message]);
    },
  );

  it("passes when its method is wrapped", () => {
    expect(check({ [GROUP_ROUTE]: WRAPPED_GET })).toEqual([]);
  });

  it("passes when it imports the wrapper by a path relative to its real folder", () => {
    expect(
      check({
        [GROUP_ROUTE]: lines(
          'import { apiKeyRoute } from "../../../../../features/api-keys/services/api-key-route";',
          `export const GET = ${WRAPPED_CALL};`,
        ),
      }),
    ).toEqual([]);
  });

  it("is reported by its real path for an operation that is a variable", () => {
    expect(
      check({ [GROUP_ROUTE]: wrappedWith("{ operation: name }") }),
    ).toEqual([
      "src/app/api/(public)/v1/x/route.ts#GET needs a string literal as operation",
    ]);
  });

  it.each([
    [
      "src/app/(site)/api/report/route.ts",
      "src/app/(site)/api/report/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ],
    [
      "src/app/api/(public)/report/route.ts",
      "src/app/api/(public)/report/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ],
  ])("at %s is reported for the import of the key check", (file, message) => {
    expect(check({ [file]: IMPORT_CHECK })).toEqual([message]);
  });

  it("is covered by an exception for its real path", () => {
    expect(
      check(
        { [GROUP_ROUTE]: PLAIN_GET },
        { exceptions: { [GROUP_KEY]: "a public status page" } },
      ),
    ).toEqual([]);
  });

  it("is not covered by an exception for its address", () => {
    expect(
      check(
        { [GROUP_ROUTE]: PLAIN_GET },
        { exceptions: { [GET_KEY]: "a public status page" } },
      ).sort(),
    ).toEqual([STALE, GROUP_REPORTED]);
  });

  it("makes its exception stale by its real path when it is wrapped", () => {
    expect(
      check(
        { [GROUP_ROUTE]: WRAPPED_GET },
        { exceptions: { [GROUP_KEY]: "a public status page" } },
      ),
    ).toEqual([
      'api-routes.project.json: withoutApiKeyRoute["src/app/api/(public)/v1/x/route.ts#GET"] is stale. Remove the entry.',
    ]);
  });

  it.each([
    "src/app/(site)/apis/v1/x/route.ts",
    "src/app/(site)/v1/x/route.ts",
    "src/app/(api)/v1/x/route.ts",
    "src/app/api(internal)/v1/x/route.ts",
    "src/app/(.)api/v1/x/route.ts",
  ])("at %s is outside /api/ and is not checked", (file) => {
    expect(check({ [file]: lines(IMPORT_CHECK, PLAIN_GET) })).toEqual([]);
  });

  it.each([
    "src/app/api/(v1)/x/route.ts",
    "src/app/api/v1(beta)/x/route.ts",
    "src/app/api/(.)public/v1/x/route.ts",
    "src/app/api/public(x)/v1/x/route.ts",
    "src/app/(site)/api/uploads/route.ts",
  ])("at %s is outside /api/v1/ and may export a plain GET", (file) => {
    expect(check({ [file]: PLAIN_GET })).toEqual([]);
  });
});

describe("a file in a parallel slot, which is not part of the address", () => {
  const SLOT_ROUTE = "src/app/api/@s/v1/x/route.ts";
  const SLOT_REPORTED =
    "src/app/api/@s/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.";
  const IMPORT_CHECK =
    'import { checkApiKey } from "@/features/api-keys/services/authenticate-api-key";';

  it.each([
    [SLOT_ROUTE, SLOT_REPORTED],
    [
      "src/app/@s/api/v1/x/route.ts",
      "src/app/@s/api/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
    [
      "src/app/(site)/@s/api/@t/(public)/v1/x/route.ts",
      "src/app/(site)/@s/api/@t/(public)/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    ],
  ])(
    "at %s is reported for a plain method by its real path",
    (file, message) => {
      expect(check({ [file]: PLAIN_GET })).toEqual([message]);
    },
  );

  it("at src/app/@s/api/report/route.ts is reported for the import of the key check", () => {
    expect(check({ "src/app/@s/api/report/route.ts": IMPORT_CHECK })).toEqual([
      "src/app/@s/api/report/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ]);
  });

  it("is covered by an exception for its real path", () => {
    expect(
      check(
        { [SLOT_ROUTE]: PLAIN_GET },
        {
          exceptions: {
            "src/app/api/@s/v1/x/route.ts#GET": "a public status page",
          },
        },
      ),
    ).toEqual([]);
  });

  it.each([
    "src/app/a@s/api/v1/x/route.ts",
    "src/app/@s/apis/v1/x/route.ts",
    "src/app/@api/v1/x/route.ts",
    "src/app/api@s/v1/x/route.ts",
  ])("at %s is outside /api/ and is not checked", (file) => {
    expect(check({ [file]: lines(IMPORT_CHECK, PLAIN_GET) })).toEqual([]);
  });

  it.each([
    "src/app/api/a@s/v1/x/route.ts",
    "src/app/api/s@/v1/x/route.ts",
    "src/app/api/@v1/x/route.ts",
    "src/app/api/v1@s/x/route.ts",
    "src/app/@s/api/uploads/route.ts",
  ])("at %s is outside /api/v1/ and may export a plain GET", (file) => {
    expect(check({ [file]: PLAIN_GET })).toEqual([]);
  });
});

describe("the operation of apiKeyRoute", () => {
  it.each([
    [
      "a variable",
      lines(
        IMPORT_ROUTE,
        `export const GET = apiKeyRoute({ module: "billing", scope: "billing:read", operation: name }, ${HANDLER});`,
      ),
    ],
    [
      "a constant with a string literal",
      lines(
        IMPORT_ROUTE,
        'const name = "invoices.list";',
        `export const GET = apiKeyRoute({ module: "billing", scope: "billing:read", operation: name }, ${HANDLER});`,
      ),
    ],
    [
      "a shorthand property",
      wrappedWith('{ module: "billing", scope: "billing:read", operation }'),
    ],
    [
      "a template with a value",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation: `invoices.${name}` }',
      ),
    ],
    [
      "a joined string",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation: "invoices." + name }',
      ),
    ],
    [
      "a getter",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", get operation() { return name; } }',
      ),
    ],
    [
      "a method",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation() { return name; } }',
      ),
    ],
    [
      "missing together with the options",
      lines(IMPORT_ROUTE, "export const GET = apiKeyRoute();"),
    ],
    ["missing", wrappedWith('{ module: "billing", scope: "billing:read" }')],
    ["only in a spread", wrappedWith('{ module: "billing", ...shared }')],
    ["in options that are a variable", wrappedWith("options")],
    [
      "a literal that a spread after it can replace",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation: "invoices.list", ...shared }',
      ),
    ],
    [
      "a literal that a spread further on can replace",
      wrappedWith(
        '{ operation: "invoices.list", module: "billing", ...shared, scope: "billing:read" }',
      ),
    ],
    [
      "a literal that a computed name after it can replace",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation: "invoices.list", [key]: name }',
      ),
    ],
    [
      "a literal that a computed name with a literal value after it can replace",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", operation: "invoices.list", [key]: "invoices.export" }',
      ),
    ],
    [
      "a variable behind an import alias of the wrapper",
      lines(
        'import { apiKeyRoute as route } from "@/features/api-keys/services/api-key-route";',
        `export const GET = route({ module: "billing", scope: "billing:read", operation: name }, ${HANDLER});`,
      ),
    ],
    [
      "a variable behind an export list",
      lines(
        IMPORT_ROUTE,
        `const GET = apiKeyRoute({ module: "billing", scope: "billing:read", operation: name }, ${HANDLER});`,
        "export { GET };",
      ),
    ],
  ])("that is %s is reported", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([OPERATION_REPORTED]);
  });

  it.each([
    [
      "after a spread",
      wrappedWith('{ ...shared, operation: "invoices.list" }'),
    ],
    [
      "after a computed name",
      wrappedWith('{ [key]: name, operation: "invoices.list" }'),
    ],
    [
      "under a quoted name",
      wrappedWith(
        '{ module: "billing", scope: "billing:read", "operation": "invoices.list" }',
      ),
    ],
    [
      "next to a module and a scope that are variables",
      wrappedWith(
        "{ module, scope: SCOPE, operation: 'invoices.list', limits }",
      ),
    ],
  ])("that is a string literal %s passes", (_name, source) => {
    expect(check({ [ROUTE]: source })).toEqual([]);
  });

  it("is checked for every method", () => {
    expect(
      check({
        [ROUTE]: lines(
          WRAPPED_GET,
          `export const POST = apiKeyRoute({ module: "billing", scope: "billing:write", operation: name }, ${HANDLER});`,
        ),
      }),
    ).toEqual([
      "src/app/api/v1/x/route.ts#POST needs a string literal as operation",
    ]);
  });
});

describe("a file under src/app/api/ that takes the key check itself", () => {
  const KEYS = "@/features/api-keys/services/authenticate-api-key";

  it.each([
    [
      "authenticateApiKey",
      `import { authenticateApiKey } from "${KEYS}";`,
      AUTHENTICATE_REPORTED,
    ],
    [
      "authenticateApiKey under an alias",
      `import { authenticateApiKey as readKey } from "${KEYS}";`,
      AUTHENTICATE_REPORTED,
    ],
    [
      "authenticateApiKey next to a type",
      `import { type ApiKeyContext, authenticateApiKey } from "${KEYS}";`,
      AUTHENTICATE_REPORTED,
    ],
    [
      "authenticateApiKey through a relative path",
      'import { authenticateApiKey } from "../../../features/api-keys/services/authenticate-api-key";',
      AUTHENTICATE_REPORTED,
    ],
    ["checkApiKey", `import { checkApiKey } from "${KEYS}";`, CHECK_REPORTED],
    [
      "checkApiKey under an alias",
      `import { checkApiKey as readKey } from "${KEYS}";`,
      CHECK_REPORTED,
    ],
    [
      "authenticateApiKey in a re-export",
      `export { authenticateApiKey } from "${KEYS}";`,
      AUTHENTICATE_REPORTED,
    ],
    [
      "checkApiKey in a re-export under another name",
      `export { checkApiKey as readKey } from "${KEYS}";`,
      CHECK_REPORTED,
    ],
    [
      "authenticateApiKey from a dynamic import",
      `export async function GET(request: Request) { const { authenticateApiKey } = await import("${KEYS}"); return Response.json(await authenticateApiKey(request, "x:read")); }`,
      AUTHENTICATE_REPORTED,
    ],
    [
      "checkApiKey from a dynamic import under an alias",
      `export async function GET(request: Request) { const { checkApiKey: readKey } = await import("${KEYS}"); return Response.json(await readKey(request, "x:read")); }`,
      CHECK_REPORTED,
    ],
    [
      "checkApiKey as a property of a dynamic import",
      `export async function GET(request: Request) { return Response.json(await (await import("${KEYS}")).checkApiKey(request, "x:read")); }`,
      CHECK_REPORTED,
    ],
  ])("with %s is reported", (_name, source, message) => {
    expect(check({ [REPORT]: source })).toEqual([message]);
  });

  it("with both functions is reported for each", () => {
    expect(
      check({
        [REPORT]: `import { authenticateApiKey, checkApiKey } from "${KEYS}";`,
      }).sort(),
    ).toEqual([AUTHENTICATE_REPORTED, CHECK_REPORTED]);
  });

  it.each([
    [
      "a namespace import",
      lines(
        `import * as keys from "${KEYS}";`,
        'export const GET = async (request: Request) => Response.json(await keys.checkApiKey(request, "x:read"));',
      ),
    ],
    [
      "a dynamic import kept in a constant",
      `export async function GET(request: Request) { const keys = await import("${KEYS}"); return Response.json(await keys.checkApiKey(request, "x:read")); }`,
    ],
    [
      "a dynamic import with then",
      `export const GET = (request: Request) => import("${KEYS}").then(({ checkApiKey }) => checkApiKey(request, "x:read"));`,
    ],
    ["export * of the module", `export * from "${KEYS}";`],
    ["export * as a name", `export * as keys from "${KEYS}";`],
  ])("through %s is reported", (_name, source) => {
    expect(check({ [REPORT]: source })).toContain(CHECK_REPORTED);
  });

  it("from another file of the api-keys module is reported", () => {
    expect(
      check({
        [REPORT]: 'import { checkApiKey } from "@/features/api-keys/keys";',
      }),
    ).toEqual([CHECK_REPORTED]);
  });

  it.each([
    [
      "another module",
      'import { checkApiKey } from "@/features/partners/keys";',
    ],
    [
      "another module by a relative path",
      'import { authenticateApiKey } from "../../../features/partners/keys";',
    ],
    [
      "a module whose name starts with api-keys",
      'import { checkApiKey } from "@/features/api-keys-partners/keys";',
    ],
    ["a file next to the route", 'import { checkApiKey } from "./keys";'],
    ["an npm package", 'import { authenticateApiKey } from "partner-sdk";'],
    [
      "another module under an alias",
      'import { readKey as checkApiKey } from "@/features/partners/keys";',
    ],
    [
      "another module in a re-export",
      'export { checkApiKey } from "@/features/partners/keys";',
    ],
    [
      "another module in a dynamic import",
      'export async function GET(request: Request) { const { checkApiKey } = await import("@/features/partners/keys"); return Response.json(await checkApiKey(request)); }',
    ],
    [
      "another module in a namespace import",
      'import * as keys from "@/features/partners/keys";',
    ],
  ])("passes with a function of the same name from %s", (_name, source) => {
    expect(check({ [REPORT]: source })).toEqual([]);
  });

  it("passes with a namespace import of the wrapper", () => {
    expect(
      check({
        [REPORT]:
          'import * as routes from "@/features/api-keys/services/api-key-route";',
      }),
    ).toEqual([]);
  });

  it("is named itself, and not the route that imports the function from it", () => {
    expect(
      check({
        [REPORT]: 'import { checkApiKey } from "./keys";',
        "src/app/api/report/keys.ts": `export { checkApiKey } from "${KEYS}";`,
      }),
    ).toEqual([
      "src/app/api/report/keys.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ]);
  });

  it("is reported when it is a helper and not a route", () => {
    expect(
      check({
        "src/app/api/_lib/keys.ts": `import { checkApiKey } from "${KEYS}";`,
      }),
    ).toEqual([
      "src/app/api/_lib/keys.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ]);
  });

  it("is reported next to its plain method when it is under v1", () => {
    expect(
      check({
        [ROUTE]: lines(`import { checkApiKey } from "${KEYS}";`, PLAIN_GET),
      }).sort(),
    ).toEqual([
      "src/app/api/v1/x/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
      GET_REPORTED,
    ]);
  });

  it.each([
    ["a type import", `import type { ApiKeyContext } from "${KEYS}";`],
    ["an inline type import", `import { type ApiKeyContext } from "${KEYS}";`],
    [
      "a type import of the function",
      `import type { checkApiKey } from "${KEYS}";`,
    ],
    [
      "an inline type import of the function",
      `import { type checkApiKey } from "${KEYS}";`,
    ],
    ["a type re-export", `export type { ApiKeyContext } from "${KEYS}";`],
    [
      "a type re-export of the function",
      `export type { checkApiKey } from "${KEYS}";`,
    ],
    [
      "an inline type re-export of the function",
      `export { type checkApiKey } from "${KEYS}";`,
    ],
    [
      "the type of a module",
      `type Check = typeof import("${KEYS}")["checkApiKey"];`,
    ],
    [
      "a comment and a string",
      lines(
        `// import { checkApiKey } from "${KEYS}";`,
        `const text = 'import { checkApiKey } from "${KEYS}";';`,
      ),
    ],
  ])("with only %s passes", (_name, source) => {
    expect(check({ [REPORT]: source })).toEqual([]);
  });

  it.each([
    "src/features/api-keys/services/api-key-route.ts",
    "src/app/[locale]/(app)/report/page.tsx",
    "src/app/api-docs/route.ts",
  ])("passes at %s, which is outside src/app/api/", (file) => {
    expect(check({ [file]: `import { checkApiKey } from "${KEYS}";` })).toEqual(
      [],
    );
  });
});

describe("an exception", () => {
  it("with a reason is accepted", () => {
    expect(
      check(
        { [ROUTE]: PLAIN_GET },
        { exceptions: { [GET_KEY]: "a public status page" } },
      ),
    ).toEqual([]);
  });

  it.each(["", "   "])("with the empty reason %j is refused", (reason) => {
    expect(
      check({ [ROUTE]: PLAIN_GET }, { exceptions: { [GET_KEY]: reason } }),
    ).toEqual([NEEDS_REASON]);
  });

  it.each([
    ["a method that is wrapped now", { [ROUTE]: WRAPPED_GET }],
    ["a method that is gone", { [ROUTE]: "export const revalidate = 0;" }],
    ["a file that is gone", {}],
  ])("for %s is stale", (_name, files) => {
    expect(
      check(files, { exceptions: { [GET_KEY]: "a public status page" } }),
    ).toEqual([STALE]);
  });

  it("covers one method, not the whole route", () => {
    expect(
      check(
        { [ROUTE]: lines(PLAIN_GET, PLAIN_POST) },
        { exceptions: { [GET_KEY]: "a public status page" } },
      ),
    ).toEqual([POST_REPORTED]);
  });

  it("for a method does not allow the import of the key check", () => {
    expect(
      check(
        {
          [ROUTE]: lines(
            'import { checkApiKey } from "@/features/api-keys/services/authenticate-api-key";',
            PLAIN_GET,
          ),
        },
        { exceptions: { [GET_KEY]: "checks the key by hand" } },
      ),
    ).toEqual([
      "src/app/api/v1/x/route.ts imports checkApiKey. Use apiKeyRoute, which also records the call.",
    ]);
  });

  it("for a method does not allow an operation that is a variable, and is stale because the method is wrapped", () => {
    expect(
      check(
        { [ROUTE]: wrappedWith("{ operation: name }") },
        { exceptions: { [GET_KEY]: "the name comes from the request" } },
      ).sort(),
    ).toEqual([STALE, OPERATION_REPORTED]);
  });
});

describe("a project without the api-keys module", () => {
  it.each<[string, Record<string, string>, Record<string, string>]>([
    ["a plain method", { [ROUTE]: PLAIN_GET }, {}],
    ["a re-exported method", { [ROUTE]: 'export { GET } from "./x";' }, {}],
    [
      "a plain method in a route group",
      { "src/app/api/(public)/v1/x/route.ts": PLAIN_GET },
      {},
    ],
    [
      "an import of the key check",
      {
        [REPORT]:
          'import { authenticateApiKey } from "@/features/api-keys/services/authenticate-api-key";',
      },
      {},
    ],
    [
      "an operation that is a variable",
      { [ROUTE]: wrappedWith("{ operation: name }") },
      {},
    ],
    [
      "an exception without a reason",
      { [ROUTE]: PLAIN_GET },
      { [GET_KEY]: "" },
    ],
    ["a stale exception", {}, { [GET_KEY]: "a public status page" }],
  ])("is not checked for %s", (_name, files, exceptions) => {
    expect(check(files, { exceptions, apiKeysInstalled: false })).toEqual([]);
  });
});

describe("api-routes.project.json", () => {
  const MALFORMED =
    'api-routes.project.json must be JSON like { "withoutApiKeyRoute": { "<path>#<METHOD>": "<reason>" } }';

  it.each([null, "{}", '{ "withoutApiKeyRoute": {} }'])(
    "with the content %s has no exceptions and no problems",
    (source) => {
      expect(readApiRouteExceptions(source)).toEqual({
        exceptions: new Map(),
        problems: [],
      });
    },
  );

  it("gives each exception with its reason", () => {
    expect(
      readApiRouteExceptions(
        '{ "withoutApiKeyRoute": { "src/app/api/v1/x/route.ts#GET": "a public status page", "src/app/api/v1/y/route.ts#OPTIONS": "answers preflight" } }',
      ),
    ).toEqual({
      exceptions: new Map([
        ["src/app/api/v1/x/route.ts#GET", "a public status page"],
        ["src/app/api/v1/y/route.ts#OPTIONS", "answers preflight"],
      ]),
      problems: [],
    });
  });

  it("keeps an empty reason, so that the check can refuse it", () => {
    const { exceptions, problems } = readApiRouteExceptions(
      '{ "withoutApiKeyRoute": { "src/app/api/v1/x/route.ts#GET": "" } }',
    );

    expect(problems).toEqual([]);
    expect(
      findUnwrappedApiRoutes({
        files: new Map([[ROUTE, PLAIN_GET]]),
        exceptions,
        apiKeysInstalled: true,
      }),
    ).toEqual([NEEDS_REASON]);
  });

  it.each([
    "",
    "{ not json",
    "null",
    "[]",
    '"src/app/api/v1/x/route.ts#GET"',
    '{ "withoutApiKeyRoute": null }',
    '{ "withoutApiKeyRoute": ["src/app/api/v1/x/route.ts#GET"] }',
    '{ "withoutApiKeyRoute": { "src/app/api/v1/x/route.ts#GET": true } }',
    '{ "withoutApiKeyRoute": { "src/app/api/v1/x/route.ts#GET": null } }',
    '{ "withoutApiKeyRoutes": { "src/app/api/v1/x/route.ts#GET": "a public status page" } }',
    '{ "withoutApiKeyRoute": {}, "entrypoints": {} }',
  ])("with the content %j grants nothing and says what is wrong", (source) => {
    expect(readApiRouteExceptions(source)).toEqual({
      exceptions: new Map(),
      problems: [MALFORMED],
    });
  });

  test.prop([
    fc.dictionary(
      fc.stringMatching(/^src\/app\/api\/v1\/[a-z]{1,8}\/route\.ts#GET$/),
      fc.string(),
    ),
  ])("gives back every reason that was written to it", (reasons) => {
    const { exceptions, problems } = readApiRouteExceptions(
      JSON.stringify({ withoutApiKeyRoute: reasons }),
    );

    expect(problems).toEqual([]);
    expect(Object.fromEntries(exceptions)).toEqual({ ...reasons });
  });

  test.prop([fc.string().filter((text) => !text.trim().startsWith("{"))])(
    "never throws and never grants an exception for text that is not an object",
    (source) => {
      expect(readApiRouteExceptions(source)).toEqual({
        exceptions: new Map(),
        problems: [MALFORMED],
      });
    },
  );
});

describe("this repository", () => {
  const files = new Map(
    [...readSourceMap(repoRoot, ["src"])].filter(
      ([file]) => !/(^|\/)__tests__\/|\.test\.tsx?$/.test(file),
    ),
  );

  function readApiKeysInstalled(): boolean {
    if (!fs.existsSync(STATE_FILE)) {
      return false;
    }
    const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as {
      modules?: Record<string, unknown>;
    };
    return Object.hasOwn(state.modules ?? {}, "api-keys");
  }

  it("wraps every method of its API", () => {
    const project = readApiRouteExceptions(
      fs.existsSync(PROJECT_FILE)
        ? fs.readFileSync(PROJECT_FILE, "utf8")
        : null,
    );

    expect([
      ...project.problems,
      ...findUnwrappedApiRoutes({
        files,
        exceptions: project.exceptions,
        apiKeysInstalled: readApiKeysInstalled(),
      }),
    ]).toEqual([]);
  });

  it("would report a route that forgets the wrapper", () => {
    expect(
      findUnwrappedApiRoutes({
        files: new Map([
          ...files,
          ["src/app/api/v1/forgotten-route/route.ts", PLAIN_POST],
        ]),
        exceptions: new Map(),
        apiKeysInstalled: true,
      }),
    ).toContain(
      "src/app/api/v1/forgotten-route/route.ts#POST does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json.",
    );
  });
});
