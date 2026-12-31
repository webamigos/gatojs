// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DATA_SCOPE_EXCEPTIONS,
  findDataScopeProblems,
  findDataScopes,
  findUnscopedUses,
  readDataScopeExceptions,
} from "../../../scripts/lib/architecture/data-scopes";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const isGatoRepository = fs.existsSync(path.join(repoRoot, "gato/gato.json"));
const PROJECT_FILE = path.join(repoRoot, "data-scope.project.json");

const SCHEMA = `
model User {
  id              String    @id @default(uuid(4)) @db.Uuid
  createdRequests Request[]
}

model Customer {
  id             String    @id @default(uuid(7)) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  name           String
  requests       Request[]
  contacts       Contact[]

  @@index([organizationId])
  @@map("customers")
}

model Contact {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  customerId     String   @map("customer_id") @db.Uuid
  customer       Customer @relation(fields: [customerId], references: [id])
}

model Request {
  id             String        @id @default(uuid(7)) @db.Uuid
  organizationId String        @map("organization_id") @db.Uuid
  title          String
  createdById    String?       @map("created_by_id") @db.Uuid
  customerId     String?       @map("customer_id") @db.Uuid
  createdBy      User?         @relation(fields: [createdById], references: [id])
  customer       Customer?     @relation(fields: [customerId], references: [id])
  items          RequestItem[]
}

model RequestItem {
  id             String  @id @default(uuid(7)) @db.Uuid
  organizationId String  @map("organization_id") @db.Uuid
  requestId      String  @map("request_id") @db.Uuid
  request        Request @relation(fields: [requestId], references: [id])
}

model Board {
  id             String @id @default(uuid(7)) @db.Uuid
  organizationId String @map("organization_id") @db.Uuid
  requests       Int
}

model PurchaseOrder {
  id             String @id @default(uuid(7)) @db.Uuid
  organizationId String @map("organization_id") @db.Uuid
}
`;

const FILE = "src/features/requests/list.ts";
const SCOPE_FILE = "src/features/requests/request-scope.ts";

const lines = (...rows: string[]) => rows.join("\n");

const MODEL_AS_TEXT: [string, string][] = [
  ["as const", 'model: "Request" as const'],
  ["satisfies", 'model: "Request" satisfies string'],
  ["parentheses", 'model: ("Request")'],
  ["!", 'model: "Request"!'],
  ["all of them", 'model: (("Request" as const) satisfies string)!'],
];

const DEFINITION_IN_THE_FILE: [string, (factory: string) => string][] = [
  ["as const", (factory) => `${factory}({ model: "Request", own } as const)`],
  [
    "satisfies",
    (factory) => `${factory}({ model: "Request", own } satisfies Definition)`,
  ],
  ["parentheses", (factory) => `${factory}(({ model: "Request", own }))`],
  ["!", (factory) => `${factory}({ model: "Request", own }!)`],
  ["a constant", (factory) => `${factory}(definition)`],
  ["a constant as const", (factory) => `${factory}(definitionAsConst)`],
  ["a constant and a cast", (factory) => `${factory}(definition as never)`],
];

const DEFINITIONS_IN_THE_FILE = lines(
  'const definition = { model: "Request", own };',
  'const definitionAsConst = { model: "Request", own } as const;',
);

const scopeOf = (model: string, name: string) =>
  lines(
    'import { defineDataScope } from "@/shared/lib/auth/data-scope";',
    `export const ${name} = defineDataScope({`,
    `  model: "${model}",`,
    '  everyRecord: "requests.view-all",',
    "  own: ({ userId }) => ({ createdById: userId }),",
    "});",
  );

const REQUEST_SCOPE = { [SCOPE_FILE]: scopeOf("Request", "requestScope") };
const CUSTOMER_SCOPE = {
  "src/features/customers/customer-scope.ts": scopeOf(
    "Customer",
    "customerScope",
  ),
};

const IMPORT_PRISMA = 'import { prisma } from "@/shared/lib/prisma";';
const IMPORT_SCOPE = 'import { requestScope } from "./request-scope";';
const IMPORT_CUSTOMER_SCOPE =
  'import { customerScope } from "@/features/customers/customer-scope";';

const REPORTED =
  'src/features/requests/list.ts#listRequests reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").';

const sourcesOf = (files: Record<string, string>) =>
  Object.entries(files).map(([file, source]) => ({ path: file, source }));

function messagesOf(files: Record<string, string>): string[] {
  return findUnscopedUses(sourcesOf(files), SCHEMA)
    .map(({ message }) => message)
    .sort();
}

function keysOf(files: Record<string, string>): string[] {
  return findUnscopedUses(sourcesOf(files), SCHEMA)
    .map(({ key }) => key)
    .sort();
}

const listing = (statement: string, imports = IMPORT_SCOPE) => ({
  ...REQUEST_SCOPE,
  [FILE]: lines(
    IMPORT_PRISMA,
    imports,
    "export async function listRequests(context: OrgContext, tx: Tx, id: string) {",
    "  const { organizationId } = context;",
    `  ${statement}`,
    "}",
  ),
});

const UNSCOPED_LIST =
  "return prisma.request.findMany({ where: { organizationId } });";

describe("findDataScopes", () => {
  it("finds every scope with its model, name and file", () => {
    expect(
      findDataScopes(sourcesOf({ ...REQUEST_SCOPE, ...CUSTOMER_SCOPE })),
    ).toEqual([
      {
        model: "Request",
        name: "requestScope",
        path: "src/features/requests/request-scope.ts",
      },
      {
        model: "Customer",
        name: "customerScope",
        path: "src/features/customers/customer-scope.ts",
      },
    ]);
  });

  it("finds two scopes in one file", () => {
    expect(
      findDataScopes(
        sourcesOf({
          "src/features/requests/scopes.ts": lines(
            'import { defineDataScope } from "@/shared/lib/auth/data-scope";',
            'export const requestScope = defineDataScope({ model: "Request", everyRecord: "a.b", own });',
            'export const customerScope = defineDataScope({ model: "Customer", everyRecord: "a.b", own });',
          ),
        }),
      ),
    ).toEqual([
      {
        model: "Request",
        name: "requestScope",
        path: "src/features/requests/scopes.ts",
      },
      {
        model: "Customer",
        name: "customerScope",
        path: "src/features/requests/scopes.ts",
      },
    ]);
  });

  const REQUEST_SCOPE_FOUND = [
    {
      model: "Request",
      name: "requestScope",
      path: "src/features/requests/request-scope.ts",
    },
  ];

  it.each(MODEL_AS_TEXT)("reads the model through %s", (_name, model) => {
    expect(
      findDataScopes(
        sourcesOf({
          [SCOPE_FILE]: `export const requestScope = defineDataScope({ ${model}, own });`,
        }),
      ),
    ).toEqual(REQUEST_SCOPE_FOUND);
  });

  it.each(DEFINITION_IN_THE_FILE)(
    "reads the definition through %s",
    (_name, call) => {
      expect(
        findDataScopes(
          sourcesOf({
            [SCOPE_FILE]: lines(
              DEFINITIONS_IN_THE_FILE,
              `export const requestScope = ${call("defineDataScope")};`,
            ),
          }),
        ),
      ).toEqual(REQUEST_SCOPE_FOUND);
    },
  );

  it("does not take the definition of something else for a scope", () => {
    expect(
      findDataScopes(
        sourcesOf({
          "src/features/requests/request-archive.ts":
            'export const requestArchive = defineArchive({ key: "requests.request", model: "Request" });',
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    "src/features/requests/__tests__/request-scope.ts",
    "src/features/requests/request-scope.test.ts",
  ])("leaves out a scope of a test in %s", (file) => {
    expect(
      findDataScopes(sourcesOf({ [file]: scopeOf("Request", "requestScope") })),
    ).toEqual([]);
  });
});

describe("a query of a model with a scope", () => {
  it("without the scope is reported with its file and function", () => {
    expect(findUnscopedUses(sourcesOf(listing(UNSCOPED_LIST)), SCHEMA)).toEqual(
      [
        {
          key: "src/features/requests/list.ts#listRequests",
          message:
            'src/features/requests/list.ts#listRequests reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").',
        },
      ],
    );
  });

  it.each([
    "findMany",
    "findFirst",
    "findFirstOrThrow",
    "findUnique",
    "findUniqueOrThrow",
    "count",
    "aggregate",
    "groupBy",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "upsert",
    "delete",
    "deleteMany",
  ])("through %s is reported", (method) => {
    expect(
      messagesOf(
        listing(
          `return prisma.request.${method}({ where: { organizationId } });`,
        ),
      ),
    ).toEqual([REPORTED]);
  });

  it.each(["create", "createMany", "createManyAndReturn"])(
    "through %s passes, because it shows nobody a record",
    (method) => {
      expect(
        messagesOf(listing(`return prisma.request.${method}({ data });`)),
      ).toEqual([]);
    },
  );

  it.each([
    ["a transaction", "return tx.request.findMany({});"],
    ["another name", "return database.request.findMany({});"],
    ["a property", "return this.db.request.findMany({});"],
    ["a call", "return clientOf(context).request.findMany({});"],
    ["brackets around the model", 'return prisma["request"].findMany({});'],
    ["brackets around the method", 'return prisma.request["findMany"]({});'],
    [
      "a transaction callback",
      "return prisma.$transaction(async (t) => { await t.request.count(); });",
    ],
    [
      "a condition of another function",
      "return prisma.request.findMany({ where: whereOf(context) });",
    ],
    [
      "a constant",
      "const requests = prisma.request; return requests.findMany();",
    ],
    [
      "a delegate taken from the client",
      "const { request } = prisma; return request.findMany();",
    ],
    [
      "a delegate taken from the client under another name",
      "const { request: rows } = prisma; return rows.findMany();",
    ],
    ["a cast", "return (prisma.request as never).findMany();"],
    ["satisfies", "return (prisma.request satisfies object).findMany();"],
    ["a non-null assertion", "return prisma.request!.findMany();"],
  ])("through %s is reported", (_name, statement) => {
    expect(messagesOf(listing(statement))).toEqual([REPORTED]);
  });

  it.each(["findMany", "findFirst", "findFirstOrThrow", "count", "deleteMany"])(
    "through %s without arguments is reported",
    (method) => {
      expect(messagesOf(listing(`return prisma.request.${method}();`))).toEqual(
        [REPORTED],
      );
    },
  );

  it.each([
    "findUnique",
    "findUniqueOrThrow",
    "aggregate",
    "groupBy",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "upsert",
    "delete",
  ])("is not a call of %s without arguments", (method) => {
    expect(messagesOf(listing(`return http.request.${method}();`))).toEqual([]);
  });

  test.prop([fc.stringMatching(/^client[A-Za-z0-9_$]{0,8}$/)])(
    "is reported whatever the name of the client is",
    (client) => {
      expect(
        messagesOf(listing(`return ${client}.request.findMany({});`)),
      ).toEqual([REPORTED]);
    },
  );

  it.each([
    [
      "where",
      "return prisma.request.findMany({ where: requestScope.where(context, { organizationId }) });",
    ],
    [
      "every",
      'return prisma.request.findMany({ where: { organizationId, ...requestScope.every("nightly report") } });',
    ],
    [
      "assertVisible",
      "await requestScope.assertVisible(prisma, context, id); return prisma.request.findFirst({ where: { id, organizationId } });",
    ],
    [
      "where before the query",
      "const where = requestScope.where(context, { organizationId }); return prisma.$transaction((t) => t.request.findMany({ where }));",
    ],
  ])("passes with %s of the scope", (_name, statement) => {
    expect(messagesOf(listing(statement))).toEqual([]);
  });

  it.each([
    ["its model", "log(requestScope.model); "],
    ["the scope as a value", "log(requestScope); "],
  ])("is reported when the function only mentions %s", (_name, mention) => {
    expect(messagesOf(listing(`${mention}${UNSCOPED_LIST}`))).toEqual([
      REPORTED,
    ]);
  });

  it.each(["cache.request.delete(id);", "form.request.update({ title });"])(
    "is also a call with an argument on another object: %s",
    (statement) => {
      expect(messagesOf(listing(statement))).toEqual([REPORTED]);
    },
  );

  it("in a comment or a string is not a use", () => {
    expect(
      messagesOf(
        listing('// prisma.request.findMany()\n  return "tx.request.count()";'),
      ),
    ).toEqual([]);
  });

  it("is not a method of the same name on something that is no model", () => {
    expect(
      messagesOf(
        listing('return http.request.send("/requests"), http.request.on("x");'),
      ),
    ).toEqual([]);
  });

  it("is not reported when the model has no scope", () => {
    expect(
      messagesOf(
        listing(
          "return prisma.customer.findMany({ where: { organizationId } });",
        ),
      ),
    ).toEqual([]);
    expect(messagesOf({ [FILE]: listing(UNSCOPED_LIST)[FILE] })).toEqual([]);
  });

  it("finds the delegate of a model with a name of two words", () => {
    expect(
      messagesOf({
        "src/features/orders/order-scope.ts": scopeOf(
          "PurchaseOrder",
          "orderScope",
        ),
        "src/features/orders/list.ts":
          "export const listOrders = () => prisma.purchaseOrder.findMany();",
      }),
    ).toEqual([
      'src/features/orders/list.ts#listOrders reads PurchaseOrder without its data scope. Use orderScope.where(...), orderScope.assertVisible(...) or orderScope.every("<reason>").',
    ]);
  });

  it.each([
    "src/features/requests/__tests__/rows.ts",
    "src/features/requests/list.test.ts",
    "src/generated/prisma/models/Request.ts",
    "src/test/integration/rows.ts",
  ])("in %s is not checked", (file) => {
    expect(
      messagesOf({ ...REQUEST_SCOPE, [file]: listing(UNSCOPED_LIST)[FILE] }),
    ).toEqual([]);
  });

  it("in a page is reported after its markup", () => {
    expect(
      messagesOf({
        ...REQUEST_SCOPE,
        "src/app/requests/page.tsx": lines(
          "export default async function RequestsPage() {",
          '  const title = <h1 className="title">Requests</h1>;',
          "  const rows = await prisma.request.findMany();",
          "  return <main>{title}{rows.length}</main>;",
          "}",
        ),
      }),
    ).toEqual([
      'src/app/requests/page.tsx#RequestsPage reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").',
    ]);
  });
});

describe("the import of a scope", () => {
  const SCOPED = (name: string) =>
    `return prisma.request.findMany({ where: ${name}.where(context, { organizationId }) });`;

  it.each([
    [
      "an alias",
      'import { requestScope as visible } from "./request-scope";',
      "visible",
    ],
    [
      "the path of the application",
      'import { requestScope } from "@/features/requests/request-scope";',
      "requestScope",
    ],
  ])("passes through %s", (_name, imports, name) => {
    expect(messagesOf(listing(SCOPED(name), imports))).toEqual([]);
  });

  it("passes through a file that exports it again", () => {
    expect(
      messagesOf(
        listing(
          SCOPED("requestScope"),
          'import { requestScope } from "@/features/requests/api";',
        ),
      ),
    ).toEqual([]);
  });

  it("passes from the index of a folder, next to a scope of the same name", () => {
    expect(
      messagesOf({
        "src/features/requests/index.ts": scopeOf("Request", "requestScope"),
        "src/features/customers/customer-scope.ts": scopeOf(
          "Customer",
          "requestScope",
        ),
        [FILE]: lines(
          'import { requestScope } from "@/features/requests";',
          `export function listRequests(context) { ${SCOPED("requestScope")} }`,
        ),
      }),
    ).toEqual([]);
  });

  it("passes for a scope that is the default export", () => {
    expect(
      messagesOf({
        [SCOPE_FILE]:
          'export default defineDataScope({ model: "Request", everyRecord: "a.b", own });',
        [FILE]: lines(
          'import visible from "./request-scope";',
          `export function listRequests(context) { ${SCOPED("visible")} }`,
        ),
      }),
    ).toEqual([]);
  });

  it("that is missing does not count", () => {
    expect(messagesOf(listing(SCOPED("requestScope"), ""))).toEqual([REPORTED]);
  });

  it("from a file that exports again one of two scopes with its name does not count", () => {
    expect(
      messagesOf({
        ...listing(
          SCOPED("requestScope"),
          'import { requestScope } from "@/features/shared/api";',
        ),
        "src/features/customers/customer-scope.ts": scopeOf(
          "Customer",
          "requestScope",
        ),
      }),
    ).toEqual([REPORTED]);
  });

  it("of another model with the same name does not count", () => {
    expect(
      messagesOf({
        "src/features/customers/customer-scope.ts": scopeOf(
          "Customer",
          "requestScope",
        ),
        ...listing(
          SCOPED("requestScope"),
          'import { requestScope } from "@/features/customers/customer-scope";',
        ),
      }),
    ).toEqual([REPORTED]);
  });

  it("of another model does not count", () => {
    expect(
      messagesOf({
        ...CUSTOMER_SCOPE,
        ...listing(SCOPED("customerScope"), IMPORT_CUSTOMER_SCOPE),
      }),
    ).toEqual([REPORTED]);
  });

  it("of another model under the name of this scope does not count", () => {
    expect(
      messagesOf({
        ...CUSTOMER_SCOPE,
        ...listing(
          SCOPED("requestScope"),
          'import { customerScope as requestScope } from "@/features/customers/customer-scope";',
        ),
      }),
    ).toEqual([REPORTED]);
  });

  it("is not needed in the file that defines the scope", () => {
    expect(
      messagesOf({
        [SCOPE_FILE]: lines(
          REQUEST_SCOPE[SCOPE_FILE],
          "export function listRequests(context: OrgContext) {",
          "  return prisma.request.findMany({ where: requestScope.where(context, { organizationId }) });",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("the function that is named", () => {
  const KEY = (source: string) =>
    keysOf({ ...REQUEST_SCOPE, [FILE]: lines(IMPORT_PRISMA, source) });

  it.each([
    [
      "a function that is not exported",
      "async function readAll() { return prisma.request.findMany(); }",
      "src/features/requests/list.ts#readAll",
    ],
    [
      "a constant with an arrow function",
      "export const readAll = () => prisma.request.findMany();",
      "src/features/requests/list.ts#readAll",
    ],
    [
      "a constant with a wrapped function",
      "export const readAll = cache(async () => prisma.request.findMany());",
      "src/features/requests/list.ts#readAll",
    ],
    [
      "the outer one of two functions",
      "export function outer() { const inner = () => prisma.request.findMany(); return inner(); }",
      "src/features/requests/list.ts#outer",
    ],
    [
      "the constant around a method of an object",
      "export const rows = { all() { return prisma.request.findMany(); } };",
      "src/features/requests/list.ts#rows",
    ],
    [
      "a method of a class",
      "export class Rows { all() { return prisma.request.findMany(); } }",
      "src/features/requests/list.ts#all",
    ],
    [
      "a getter of a class",
      "export class Rows { get all() { return prisma.request.findMany(); } }",
      "src/features/requests/list.ts#all",
    ],
    [
      "a property of a class",
      "export class Rows { all = () => prisma.request.findMany(); }",
      "src/features/requests/list.ts#all",
    ],
    [
      "one name for the methods of two classes",
      "class A { all() { return prisma.request.count(); } } class B { all() { return prisma.request.count(); } }",
      "src/features/requests/list.ts#all",
    ],
    [
      "a constructor",
      "export class Rows { constructor() { prisma.request.findMany(); } }",
      "src/features/requests/list.ts#constructor",
    ],
    [
      "a default export without a name",
      "export default function () { return prisma.request.findMany(); }",
      "src/features/requests/list.ts#default",
    ],
    [
      "a wrapped default export",
      "export default cache(() => prisma.request.findMany());",
      "src/features/requests/list.ts#default",
    ],
    [
      "the module, outside a function",
      "await prisma.request.deleteMany();",
      "src/features/requests/list.ts#<module>",
    ],
  ])("is %s", (_name, source, key) => {
    expect(KEY(source)).toEqual([key]);
  });

  it("is named once for two queries of one model", () => {
    expect(
      messagesOf(
        listing(
          "return Promise.all([prisma.request.findMany(), prisma.request.count()]);",
        ),
      ),
    ).toEqual([REPORTED]);
  });

  it("is named once for each of two models", () => {
    expect(
      messagesOf({
        ...CUSTOMER_SCOPE,
        ...listing(
          "return Promise.all([prisma.request.findMany(), prisma.customer.count()]);",
        ),
      }),
    ).toEqual([
      'src/features/requests/list.ts#listRequests reads Customer without its data scope. Use customerScope.where(...), customerScope.assertVisible(...) or customerScope.every("<reason>").',
      REPORTED,
    ]);
  });

  it("is named for the model whose scope it forgot, not for the other one", () => {
    expect(
      messagesOf({
        ...CUSTOMER_SCOPE,
        ...listing(
          "return Promise.all([prisma.request.findMany(), prisma.customer.count({ where: customerScope.where(context, { organizationId }) })]);",
          lines(IMPORT_SCOPE, IMPORT_CUSTOMER_SCOPE),
        ),
      }),
    ).toEqual([REPORTED]);
  });

  it("is each one that forgot, after and before one that did not", () => {
    expect(
      KEY(
        lines(
          IMPORT_SCOPE,
          "export const first = () => prisma.request.findMany();",
          "export const good = (context) => prisma.request.findMany({ where: requestScope.where(context, {}) });",
          "export function last() { return prisma.request.count(); }",
        ),
      ),
    ).toEqual([
      "src/features/requests/list.ts#first",
      "src/features/requests/list.ts#last",
    ]);
  });

  it("is the module when only a function of the file uses the scope", () => {
    expect(
      KEY(
        lines(
          IMPORT_SCOPE,
          "export const good = (context) => prisma.request.findMany({ where: requestScope.where(context, {}) });",
          "await prisma.request.deleteMany();",
        ),
      ),
    ).toEqual(["src/features/requests/list.ts#<module>"]);
  });

  it("is found in every file", () => {
    expect(
      keysOf({
        ...REQUEST_SCOPE,
        "src/features/a/a.ts":
          "export const a = () => prisma.request.findMany();",
        "src/features/b/b.ts":
          "export const b = () => prisma.request.findMany();",
      }),
    ).toEqual(["src/features/a/a.ts#a", "src/features/b/b.ts#b"]);
  });
});

describe("a query of another model that brings the records along", () => {
  it.each([
    [
      "an include",
      "return prisma.customer.findMany({ where: { organizationId }, include: { requests: true } });",
    ],
    [
      "an include with a condition",
      "return prisma.customer.findMany({ include: { requests: { where: { status } } } });",
    ],
    [
      "a select",
      "return prisma.customer.findMany({ select: { requests: { select: { title: true } } } });",
    ],
    [
      "a nested include",
      "return prisma.contact.findMany({ include: { customer: { include: { requests: true } } } });",
    ],
    [
      "a nested select",
      "return prisma.contact.findMany({ select: { customer: { select: { requests: true } } } });",
    ],
    [
      "an include in a select",
      "return prisma.contact.findMany({ select: { customer: { include: { requests: true } } } });",
    ],
    [
      "a count in an include",
      "return prisma.customer.findMany({ include: { _count: { select: { requests: true } } } });",
    ],
    [
      "a count in a select",
      "return prisma.customer.findMany({ select: { _count: { select: { requests: true } } } });",
    ],
    [
      "a nested count",
      "return prisma.contact.findMany({ include: { customer: { include: { _count: { select: { requests: true } } } } } });",
    ],
    [
      "a count of every relation in an include",
      "return prisma.customer.findMany({ include: { _count: true } });",
    ],
    [
      "a count of every relation in a select",
      "return prisma.customer.findMany({ select: { id: true, _count: true } });",
    ],
    [
      "a nested count of every relation",
      "return prisma.contact.findMany({ include: { customer: { include: { _count: true } } } });",
    ],
    [
      "a relation to one record",
      "return tx.requestItem.findFirst({ where: { organizationId }, include: { request: true } });",
    ],
    [
      "a relation with a name of its own",
      "return prisma.user.findMany({ select: { createdRequests: { select: { id: true } } } });",
    ],
    [
      "the answer of an update",
      "return prisma.customer.update({ where: { id, organizationId }, data, include: { requests: true } });",
    ],
    [
      "the answer of a create",
      "return prisma.customer.create({ data, include: { requests: true } });",
    ],
    [
      "a query in a constant",
      "const query = { include: { requests: true } }; return prisma.customer.findMany(query);",
    ],
    [
      "an include in a constant",
      "const include = { requests: true }; return prisma.customer.findMany({ include });",
    ],
    [
      "an include in a constant with as const",
      "const include = { requests: true } as const; return prisma.customer.findMany({ include });",
    ],
    [
      "an include in a constant with satisfies",
      "const include = { requests: true } satisfies Prisma.CustomerInclude; return prisma.customer.findMany({ include });",
    ],
    [
      "the first of two includes",
      "return prisma.customer.findMany({ include: id ? { requests: true } : { contacts: true } });",
    ],
    [
      "the second of two includes",
      "return prisma.customer.findMany({ include: id ? { contacts: true } : { requests: true } });",
    ],
    [
      "an include under a condition",
      "return prisma.customer.findMany({ include: { ...(id && { requests: true }) } });",
    ],
    [
      "a constant spread into an include",
      "const base = { requests: true }; return prisma.customer.findMany({ include: { contacts: true, ...base } });",
    ],
    [
      "an include in a call",
      "return prisma.customer.findMany({ include: Prisma.validator()({ requests: true }) });",
    ],
    [
      "constants that refer to each other in a circle",
      "const a = { include: b }; const b = { requests: c }; const c = { include: d }; const d = { customer: a }; return prisma.customer.findMany(a);",
    ],
  ])("through %s is reported", (_name, statement) => {
    expect(messagesOf(listing(statement))).toEqual([REPORTED]);
  });

  it("through a count of every relation is reported for each model with a scope", () => {
    expect(
      messagesOf({
        "src/features/contacts/contact-scope.ts": scopeOf(
          "Contact",
          "contactScope",
        ),
        ...listing(
          "return prisma.customer.findMany({ include: { _count: true } });",
        ),
      }),
    ).toEqual([
      'src/features/requests/list.ts#listRequests reads Contact without its data scope. Use contactScope.where(...), contactScope.assertVisible(...) or contactScope.every("<reason>").',
      REPORTED,
    ]);
  });

  it.each([
    [
      "a count of the rows themselves in aggregate",
      "return prisma.customer.aggregate({ where: { organizationId }, _count: true });",
    ],
    [
      "a count of the rows themselves in groupBy",
      'return prisma.customer.groupBy({ by: ["name"], where: { organizationId }, _count: true });',
    ],
    [
      "a count of every relation of a model without a relation to it",
      "return prisma.board.findMany({ include: { _count: true } });",
    ],
  ])("does not mean %s", (_name, statement) => {
    expect(messagesOf(listing(statement))).toEqual([]);
  });

  it("passes with the scope in the include", () => {
    expect(
      messagesOf(
        listing(
          "return prisma.customer.findMany({ include: { requests: { where: requestScope.where(context, { organizationId }) } } });",
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      "a column with the name of the relation",
      "return prisma.board.findMany({ select: { requests: true } });",
    ],
    [
      "another relation",
      "return prisma.customer.findMany({ include: { contacts: true, _count: { select: { contacts: true } } } });",
    ],
    [
      "a relation that is left out",
      "return prisma.customer.findMany({ include: { requests: false } });",
    ],
    [
      "a constant that spreads itself",
      "const include = { ...include, contacts: true }; return prisma.customer.findMany({ include });",
    ],
    [
      "a constant that is itself",
      "const include = include; return prisma.customer.findMany({ include });",
    ],
  ])("does not mean %s", (_name, statement) => {
    expect(messagesOf(listing(statement))).toEqual([]);
  });

  it.each([
    [
      "a relation",
      "export const read = () => prisma.user.findMany({ select: { createdRequests: true } });",
    ],
    [
      "a count of every relation",
      "export const read = () => prisma.customer.findMany({ include: { _count: true } });",
    ],
  ])("is found in a file that names only %s", (_name, source) => {
    expect(
      keysOf({ ...REQUEST_SCOPE, "src/features/reports/read.ts": source }),
    ).toEqual(["src/features/reports/read.ts#read"]);
  });

  it("is found in the one of two functions whose include has it", () => {
    expect(
      keysOf({
        ...REQUEST_SCOPE,
        [FILE]: lines(
          "export function a() { const include = { requests: true }; return prisma.customer.findMany({ include }); }",
          "export function b() { const include = { contacts: true }; return prisma.contact.findMany({ include }); }",
        ),
      }),
    ).toEqual(["src/features/requests/list.ts#a"]);
  });

  it("names the function for the model it reads too", () => {
    expect(
      messagesOf({
        ...CUSTOMER_SCOPE,
        ...listing(
          "return prisma.request.findMany({ where: requestScope.where(context, { organizationId }), include: { customer: true } });",
        ),
      }),
    ).toEqual([
      'src/features/requests/list.ts#listRequests reads Customer without its data scope. Use customerScope.where(...), customerScope.assertVisible(...) or customerScope.every("<reason>").',
    ]);
  });
});

describe("a workflow or an archive of a model with a scope", () => {
  const DEFINITIONS = {
    "src/features/requests/request-workflow.ts": lines(
      'import { defineWorkflow } from "@/features/workflows/define-workflow";',
      'export const requestWorkflow = defineWorkflow({ key: "requests.request", model: "Request", field: "status" });',
    ),
    "src/features/requests/request-archive.ts": lines(
      'import { defineArchive } from "@/shared/lib/archive/define-archive";',
      'export const requestArchive = defineArchive({ key: "requests.request", model: "Request" });',
    ),
    "src/features/customers/customer-workflow.ts":
      'export const customerWorkflow = defineWorkflow({ key: "customers.customer", model: "Customer", field: "status" });',
    "src/features/customers/customer-archive.ts":
      'export const customerArchive = defineArchive({ key: "customers.customer", model: "Customer" });',
  };
  const IMPORTS = lines(
    IMPORT_SCOPE,
    'import { applyTransition, runTransition } from "@/features/workflows/api";',
    'import { getStatusHistoryQuery } from "@/features/workflows/server";',
    'import { runArchive, runRestore } from "@/shared/lib/archive/run-archive";',
    'import { requestWorkflow } from "./request-workflow";',
    'import { requestArchive } from "./request-archive";',
    'import { customerWorkflow } from "@/features/customers/customer-workflow";',
    'import { customerArchive } from "@/features/customers/customer-archive";',
  );
  const using = (statement: string) => ({
    ...DEFINITIONS,
    ...listing(statement, IMPORTS),
  });

  it.each([
    "return runTransition(requestWorkflow, context, input, within);",
    "return applyTransition(tx, requestWorkflow, actor, input);",
    "return applyTransitionWithActor(tx, requestWorkflow, actor, input);",
    "return runTransition(context, requestWorkflow, input, within);",
    "return applyTransition(tx, actor, requestWorkflow, input);",
    "return runArchive(requestArchive, context, input, within);",
    "return runRestore(requestArchive, context, input, within);",
    "return getStatusHistoryQuery(requestWorkflow, id);",
  ])("without the scope is reported: %s", (statement) => {
    expect(messagesOf(using(statement))).toEqual([REPORTED]);
  });

  it.each([
    "return runTransition(requestWorkflow, context, input, within);",
    "return applyTransition(tx, requestWorkflow, actor, input);",
    "return applyTransitionWithActor(tx, requestWorkflow, actor, input);",
    "return runTransition(context, requestWorkflow, input, within);",
    "return applyTransition(tx, actor, requestWorkflow, input);",
    "return runArchive(requestArchive, context, input, within);",
    "return runRestore(requestArchive, context, input, within);",
    "return getStatusHistoryQuery(requestWorkflow, id);",
  ])("after assertVisible passes: %s", (statement) => {
    expect(
      messagesOf(
        using(
          `await requestScope.assertVisible(prisma, context, id); ${statement}`,
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    "return runTransition(customerWorkflow, context, input, within);",
    "return applyTransition(tx, customerWorkflow, actor, input);",
    "return applyTransitionWithActor(tx, customerWorkflow, actor, input);",
    "return runArchive(customerArchive, context, input, within);",
    "return runRestore(customerArchive, context, input, within);",
    "return getStatusHistoryQuery(customerWorkflow, id);",
    "return runTransition(unknownWorkflow, context, input, within);",
    "return register(requestWorkflow, requestArchive);",
  ])("of another model, or not run, passes: %s", (statement) => {
    expect(messagesOf(using(statement))).toEqual([]);
  });

  describe("in a file that names neither the model nor the scope", () => {
    const FLOW = {
      "src/features/flows/flow.ts":
        'export const flow = defineWorkflow({ key: "a.b", model: "Request" });',
    };
    const IMPORT_FLOW = 'import { flow } from "@/features/flows/flow";';

    it.each([
      [
        "a transition",
        "src/app/x/go.ts",
        "export const go = (context) => runTransition(flow, context);",
        "src/app/x/go.ts#go",
      ],
      [
        "a transition in the transaction of the caller",
        "src/app/x/go.ts",
        "export const go = (tx, actor) => applyTransition(tx, flow, actor);",
        "src/app/x/go.ts#go",
      ],
      [
        "a transition through the whole module",
        "src/app/x/go.ts",
        'import * as workflows from "@/features/workflows/api";\nexport const go = (context) => workflows.runTransition(flow, context);',
        "src/app/x/go.ts#go",
      ],
      [
        "the history",
        "src/app/x/page.tsx",
        "export const Page = () => <StatusHistory workflow={flow} />;",
        "src/app/x/page.tsx#Page",
      ],
      [
        "the history with a closing tag",
        "src/app/x/page.tsx",
        "export const Page = () => <StatusHistory workflow={flow}></StatusHistory>;",
        "src/app/x/page.tsx#Page",
      ],
    ])("is reported for %s", (_name, file, source, key) => {
      expect(
        keysOf({
          ...REQUEST_SCOPE,
          ...FLOW,
          [file]: lines(IMPORT_FLOW, source),
        }),
      ).toEqual([key]);
    });
  });

  describe.each([
    ["defineWorkflow", "runTransition"],
    ["defineArchive", "runArchive"],
  ])("defined by %s", (factory, runner) => {
    const running = (definition: string) => ({
      "src/features/requests/request-record.ts": definition,
      ...listing(
        `return ${runner}(requestRecord, context, input, within);`,
        'import { requestRecord } from "./request-record";',
      ),
    });

    it.each(MODEL_AS_TEXT)(
      "is reported with a model through %s",
      (_name, model) => {
        expect(
          messagesOf(
            running(
              `export const requestRecord = ${factory}({ key: "a.b", ${model} });`,
            ),
          ),
        ).toEqual([REPORTED]);
      },
    );

    it.each(DEFINITION_IN_THE_FILE)(
      "is reported with a definition through %s",
      (_name, call) => {
        expect(
          messagesOf(
            running(
              lines(
                DEFINITIONS_IN_THE_FILE,
                `export const requestRecord = ${call(factory)};`,
              ),
            ),
          ),
        ).toEqual([REPORTED]);
      },
    );
  });

  describe("with the history component on a page", () => {
    const PAGE = "src/app/requests/[id]/page.tsx";
    const page = (markup: string, check = "") => ({
      ...DEFINITIONS,
      ...REQUEST_SCOPE,
      [PAGE]: lines(
        'import { requestScope } from "@/features/requests/request-scope";',
        'import { requestWorkflow } from "@/features/requests/request-workflow";',
        'import { customerWorkflow } from "@/features/customers/customer-workflow";',
        'import { StatusHistory } from "@/features/workflows/components/status-history";',
        "export default async function RequestPage({ id }: Props) {",
        `  ${check}`,
        `  return <main>${markup}</main>;`,
        "}",
      ),
    });

    it.each([
      "<StatusHistory workflow={requestWorkflow} recordId={id} />",
      "<StatusHistory recordId={id} workflow={requestWorkflow} />",
      "<StatusHistory workflow={requestWorkflow} recordId={id}></StatusHistory>",
      "{open && <StatusHistory workflow={requestWorkflow} recordId={id} />}",
    ])("without the scope is reported: %s", (markup) => {
      expect(messagesOf(page(markup))).toEqual([
        'src/app/requests/[id]/page.tsx#RequestPage reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").',
      ]);
    });

    it("after assertVisible passes", () => {
      expect(
        messagesOf(
          page(
            "<StatusHistory workflow={requestWorkflow} recordId={id} />",
            "await requestScope.assertVisible(prisma, context, id);",
          ),
        ),
      ).toEqual([]);
    });

    it.each([
      "<StatusHistory workflow={customerWorkflow} recordId={id} />",
      "<StatusHistory workflow={workflow} recordId={id} />",
      "<StatusLegend workflow={requestWorkflow} />",
    ])("of another model, or another component, passes: %s", (markup) => {
      expect(messagesOf(page(markup))).toEqual([]);
    });
  });

  it("does not report the definitions", () => {
    expect(messagesOf({ ...DEFINITIONS, ...REQUEST_SCOPE })).toEqual([]);
  });

  it("names the constant of a command", () => {
    expect(
      keysOf({
        ...DEFINITIONS,
        ...REQUEST_SCOPE,
        "src/features/requests/archive-request-command.ts": lines(
          IMPORTS,
          "const archiveRequest = defineCommand({",
          '  key: "requests.archive",',
          "  run: (input, context) => runArchive(requestArchive, context, input, within),",
          "});",
          "export async function archiveRequestCommand(input: unknown) {",
          "  return runCommand(archiveRequest, input);",
          "}",
        ),
      }),
    ).toEqual([
      "src/features/requests/archive-request-command.ts#archiveRequest",
    ]);
  });
});

function problemsOf(
  files: Record<string, string>,
  exceptions: Record<string, string> = {},
): string[] {
  return findDataScopeProblems({
    files: sourcesOf(files),
    prismaSchema: SCHEMA,
    exceptions: new Map(Object.entries(exceptions)),
    shippedExceptions: {},
  });
}

describe("a scope whose model cannot be read", () => {
  const UNREADABLE =
    'src/features/requests/scope.ts: write the model of defineDataScope as a string, for example model: "Request". The test cannot read it otherwise.';
  const inScopeFile = (...rows: string[]) => ({
    "src/features/requests/scope.ts": lines(
      'import { defineDataScope } from "@/shared/lib/auth/data-scope";',
      'import { MODEL, model, base, definition } from "./contracts/names";',
      ...rows,
    ),
  });

  it.each([
    ["an imported constant", "defineDataScope({ model: MODEL, own })"],
    ["an imported constant in short", "defineDataScope({ model, own })"],
    [
      "a name of Prisma",
      "defineDataScope({ model: Prisma.ModelName.Request, own })",
    ],
    ["a call", "defineDataScope({ model: modelOf(), own })"],
    [
      "a condition",
      'defineDataScope({ model: large ? "Request" : "Customer", own })',
    ],
    ["a cast constant", "defineDataScope({ model: MODEL as never, own })"],
    ["an imported definition", "defineDataScope(definition)"],
    ["a spread definition", "defineDataScope({ ...base, own })"],
  ])("because it is %s is a problem", (_name, call) => {
    expect(
      problemsOf(inScopeFile(`export const requestScope = ${call};`)),
    ).toEqual([UNREADABLE]);
  });

  it("is a problem in a function that makes scopes", () => {
    expect(
      problemsOf(
        inScopeFile(
          "export function scopeFor(name) { return defineDataScope({ model: name, own }); }",
        ),
      ),
    ).toEqual([UNREADABLE]);
  });

  it("is a problem next to a scope that is read and a query without it", () => {
    expect(
      problemsOf({
        ...inScopeFile(
          "export const otherScope = defineDataScope({ model: MODEL, own });",
        ),
        ...listing(UNSCOPED_LIST),
      }).sort(),
    ).toEqual([REPORTED, UNREADABLE]);
  });

  it.each([
    ["a constant", 'const NAME = "Request";', "model: NAME"],
    ["a constant in short", 'const model = "Request";', "model"],
    ["a constant as const", 'const NAME = "Request" as const;', "model: NAME"],
  ])("is a problem for %s of the same file", (_name, constant, model) => {
    expect(
      problemsOf({
        "src/features/requests/scope.ts": lines(
          constant,
          `export const requestScope = defineDataScope({ ${model}, own });`,
        ),
        [FILE]: listing(UNSCOPED_LIST)[FILE],
      }),
    ).toEqual([UNREADABLE]);
  });

  it.each([
    "src/features/requests/scope.ts",
    "src/features/requests/scope.ts#<module>",
    "src/features/requests/scope.ts#requestScope",
  ])("is not excused by the exception %s, which is stale", (key) => {
    expect(
      problemsOf(
        inScopeFile(
          "export const requestScope = defineDataScope({ model: MODEL, own });",
        ),
        { [key]: "a reason" },
      ).sort(),
    ).toEqual([
      `data-scope.project.json: withoutDataScope["${key}"] is stale. Remove the entry.`,
      UNREADABLE,
    ]);
  });

  it("is no problem in a test, or for another function", () => {
    expect(
      problemsOf({
        "src/features/requests/__tests__/scope.ts":
          "export const requestScope = defineDataScope({ model: MODEL, own });",
        "src/features/requests/scope.test.ts":
          "const requestScope = defineDataScope({ model: MODEL, own });",
        "src/features/requests/other.ts":
          "export const other = defineOther({ model: MODEL, own });",
      }),
    ).toEqual([]);
  });

  it("is no problem when the model is a string", () => {
    expect(problemsOf(REQUEST_SCOPE)).toEqual([]);
  });
});

describe("the condition of a scope", () => {
  const WIDENED =
    "src/features/requests/list.ts#listRequests spreads requestScope.where(...) or puts it in an OR. Pass the other conditions as filters.";
  const VISIBLE = "requestScope.where(context, { organizationId })";

  it.each([
    [
      "spread into a condition",
      `return prisma.request.findMany({ where: { organizationId, ...${VISIBLE}, AND: [search] } });`,
    ],
    [
      "spread as the last part",
      `return prisma.request.findMany({ where: { AND: [search], ...${VISIBLE} } });`,
    ],
    [
      "spread through a cast",
      `return prisma.request.findMany({ where: { ...(${VISIBLE} as object), AND: [search] } });`,
    ],
    [
      "spread under a condition",
      `return prisma.request.findMany({ where: { organizationId, ...(id ? ${VISIBLE} : {}) } });`,
    ],
    [
      "spread from a constant",
      `const visible = ${VISIBLE}; return prisma.request.findMany({ where: { ...visible, AND: [search] } });`,
    ],
    [
      "in an OR",
      `return prisma.request.findMany({ where: { organizationId, OR: [${VISIBLE}, search] } });`,
    ],
    [
      "in an OR from a constant",
      `const visible = ${VISIBLE}; return prisma.request.findMany({ where: { organizationId, OR: [search, visible] } });`,
    ],
    [
      "deeper in an OR",
      `return prisma.request.findMany({ where: { organizationId, OR: [{ AND: [${VISIBLE}] }, search] } });`,
    ],
  ])("is a problem %s", (_name, statement) => {
    expect(problemsOf(listing(statement))).toEqual([WIDENED]);
  });

  it.each([
    [
      "spread",
      `return prisma.request.findMany({ where: { ...${VISIBLE}, AND: [search] } });`,
    ],
    [
      "in an OR",
      `return prisma.request.findMany({ where: { OR: [${VISIBLE}, search] } });`,
    ],
  ])(
    "is not excused %s by an exception, which is stale",
    (_name, statement) => {
      expect(
        problemsOf(listing(statement), {
          "src/features/requests/list.ts#listRequests": "a reason",
        }).sort(),
      ).toEqual([
        'data-scope.project.json: withoutDataScope["src/features/requests/list.ts#listRequests"] is stale. Remove the entry.',
        WIDENED,
      ]);
    },
  );

  it("is a problem with the name of its own scope", () => {
    expect(
      problemsOf({
        ...CUSTOMER_SCOPE,
        [FILE]: lines(
          IMPORT_CUSTOMER_SCOPE,
          "export const listCustomers = (context) => prisma.customer.findMany({ where: { OR: [customerScope.where(context, {}), search] } });",
        ),
      }),
    ).toEqual([
      "src/features/requests/list.ts#listCustomers spreads customerScope.where(...) or puts it in an OR. Pass the other conditions as filters.",
    ]);
  });

  it.each([
    ["alone", `return prisma.request.findMany({ where: ${VISIBLE} });`],
    [
      "in an AND",
      `return prisma.request.findMany({ where: { AND: [${VISIBLE}, search] } });`,
    ],
    [
      "with an OR in its filters",
      "return prisma.request.findMany({ where: requestScope.where(context, { organizationId, OR: [mine, search] }) });",
    ],
    [
      "with filters that are spread",
      "return prisma.request.findMany({ where: requestScope.where(context, { organizationId, ...filters }) });",
    ],
    [
      "next to a page that is spread",
      `return prisma.request.findMany({ ...page, where: ${VISIBLE} });`,
    ],
    [
      "in a query that is spread",
      `const query = { where: ${VISIBLE} }; return prisma.request.findMany({ ...query, take: 5 });`,
    ],
    [
      "in a query whose rows are spread",
      `return [...(await prisma.request.findMany({ where: ${VISIBLE} }))];`,
    ],
    [
      "replaced by every, which has no condition",
      'return prisma.request.findMany({ where: { organizationId, ...requestScope.every("nightly report") } });',
    ],
    [
      "next to a spread where of something else",
      `return prisma.request.findMany({ where: ${VISIBLE}, orderBy: { ...sorting.where(context) } });`,
    ],
  ])("is no problem %s", (_name, statement) => {
    expect(problemsOf(listing(statement))).toEqual([]);
  });
});

describe("an exception", () => {
  const KEY = "src/features/requests/list.ts#listRequests";
  const STALE =
    'data-scope.project.json: withoutDataScope["src/features/requests/list.ts#listRequests"] is stale. Remove the entry.';

  function check(
    files: Record<string, string>,
    exceptions: Record<string, string> = {},
    shippedExceptions: Record<string, string> = {},
  ): string[] {
    return findDataScopeProblems({
      files: sourcesOf(files),
      prismaSchema: SCHEMA,
      exceptions: new Map(Object.entries(exceptions)),
      shippedExceptions,
    });
  }

  const forgotten = {
    ...listing(UNSCOPED_LIST),
    "src/features/requests/other.ts":
      "export const readAll = () => prisma.request.findMany();",
  };
  const OTHER_REPORTED =
    'src/features/requests/other.ts#readAll reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").';

  it("is missing for a function that is reported", () => {
    expect(check(listing(UNSCOPED_LIST))).toEqual([REPORTED]);
  });

  it("of a project with a reason covers its function and no other", () => {
    expect(check(forgotten, { [KEY]: "a file of rows for the bank" })).toEqual([
      OTHER_REPORTED,
    ]);
  });

  it("that GatoJS ships covers its function and no other", () => {
    expect(check(forgotten, {}, { [KEY]: "checks the link only" })).toEqual([
      OTHER_REPORTED,
    ]);
  });

  it.each(["", "  "])("with the empty reason %j is refused", (reason) => {
    expect(check(listing(UNSCOPED_LIST), { [KEY]: reason })).toEqual([
      'data-scope.project.json: withoutDataScope["src/features/requests/list.ts#listRequests"] needs a reason',
    ]);
  });

  it("of a project for a function that uses the scope is stale", () => {
    expect(
      check(
        listing(
          "return prisma.request.findMany({ where: requestScope.where(context, { organizationId }) });",
        ),
        { [KEY]: "a file of rows for the bank" },
      ),
    ).toEqual([STALE]);
  });

  it("of a project for a file that is gone is stale", () => {
    expect(check({}, { [KEY]: "a file of rows for the bank" })).toEqual([
      STALE,
    ]);
  });

  it("that GatoJS ships may be unused, because a project may not have the module", () => {
    expect(check({}, {}, { [KEY]: "checks the link only" })).toEqual([]);
  });
});

describe("data-scope.project.json", () => {
  const MALFORMED =
    'data-scope.project.json must be JSON like { "withoutDataScope": { "<path>#<function>": "<reason>" } }';

  it.each([null, "{}", '{ "withoutDataScope": {} }'])(
    "with the content %j has no exceptions",
    (source) => {
      expect(readDataScopeExceptions(source)).toEqual({
        exceptions: new Map(),
        problems: [],
      });
    },
  );

  it("gives the exceptions of a project with their reasons", () => {
    expect(
      readDataScopeExceptions(
        '{ "withoutDataScope": { "src/features/x/a.ts#readAll": "a report", "src/features/x/b.ts#<module>": "" } }',
      ),
    ).toEqual({
      exceptions: new Map([
        ["src/features/x/a.ts#readAll", "a report"],
        ["src/features/x/b.ts#<module>", ""],
      ]),
      problems: [],
    });
  });

  it.each([
    "",
    "{ not json",
    "null",
    "[]",
    '"src/features/x/a.ts#readAll"',
    '{ "withoutDataScope": null }',
    '{ "withoutDataScope": ["src/features/x/a.ts#readAll"] }',
    '{ "withoutDataScope": { "src/features/x/a.ts#readAll": true } }',
    '{ "withoutDataScope": { "src/features/x/a.ts#readAll": null } }',
    '{ "withoutDataScopes": { "src/features/x/a.ts#readAll": "a report" } }',
    '{ "src/features/x/a.ts#readAll": "a report" }',
  ])("with the content %j grants nothing and says what is wrong", (source) => {
    expect(readDataScopeExceptions(source)).toEqual({
      exceptions: new Map(),
      problems: [MALFORMED],
    });
  });

  test.prop([
    fc.dictionary(
      fc.stringMatching(/^src\/features\/[a-z]{1,8}\/a\.ts#[a-z]{1,8}$/),
      fc.string(),
    ),
  ])("gives back every reason that was written to it", (reasons) => {
    const { exceptions, problems } = readDataScopeExceptions(
      JSON.stringify({ withoutDataScope: reasons }),
    );

    expect(problems).toEqual([]);
    expect(Object.fromEntries(exceptions)).toEqual({ ...reasons });
  });
});

const repository = [...readSourceMap(repoRoot, ["src"])].map(
  ([file, source]) => ({ path: file, source }),
);
const prismaSchema = listFiles(repoRoot, "prisma/schema", (file) =>
  file.endsWith(".prisma"),
)
  .map((file) => readRepoFile(repoRoot, file))
  .join("\n");

describe("the exceptions that GatoJS ships", () => {
  it("name a function of a file under src and have a reason", () => {
    for (const [key, reason] of Object.entries(DATA_SCOPE_EXCEPTIONS)) {
      expect(key).toMatch(/^src\/[^#]+\.tsx?#[^#]+$/);
      expect(reason.trim()).not.toBe("");
    }
  });
});

describe("this repository", () => {
  it("reads a model with a scope only through the scope, or with a reason", () => {
    const project = readDataScopeExceptions(
      fs.existsSync(PROJECT_FILE)
        ? fs.readFileSync(PROJECT_FILE, "utf8")
        : null,
    );

    expect([
      ...project.problems,
      ...findDataScopeProblems({
        files: repository,
        prismaSchema,
        exceptions: project.exceptions,
        shippedExceptions: DATA_SCOPE_EXCEPTIONS,
      }),
    ]).toEqual([]);
  });

  it("would report a query that forgets a new scope of its own model", () => {
    expect(
      findDataScopeProblems({
        files: [
          ...repository,
          {
            path: "src/features/forgotten/scope.ts",
            source: scopeOf("OrganizationModuleSetup", "forgottenScope"),
          },
          {
            path: "src/features/forgotten/list.ts",
            source:
              "export const listForgotten = () => prisma.organization.findMany({ include: { moduleSetups: true } });",
          },
        ],
        prismaSchema,
        exceptions: new Map(),
        shippedExceptions: DATA_SCOPE_EXCEPTIONS,
      }),
    ).toContain(
      'src/features/forgotten/list.ts#listForgotten reads OrganizationModuleSetup without its data scope. Use forgottenScope.where(...), forgottenScope.assertVisible(...) or forgottenScope.every("<reason>").',
    );
  });
});

describe.runIf(isGatoRepository)("the GatoJS repository", () => {
  it("has the scope of the uploads", () => {
    expect(findDataScopes(repository)).toContainEqual({
      model: "Upload",
      name: "uploadScope",
      path: "src/features/uploads/services/upload-scope.ts",
    });
  });

  it("has no stale exception in the shipped list", () => {
    const used = findUnscopedUses(repository, prismaSchema).map(
      ({ key }) => key,
    );

    expect(
      Object.keys(DATA_SCOPE_EXCEPTIONS).filter((key) => !used.includes(key)),
    ).toEqual([]);
  });

  it("does not excuse the list of uploads, which uses the scope", () => {
    expect(Object.keys(DATA_SCOPE_EXCEPTIONS)).not.toContain(
      "src/features/uploads/services/queries/list-uploads-query.ts#listUploadsQuery",
    );
  });

  it("does not excuse the command that deletes an upload", () => {
    expect(
      Object.keys(DATA_SCOPE_EXCEPTIONS).filter((key) =>
        key.endsWith("upload-commands.ts#deleteUpload"),
      ),
    ).toEqual([]);
  });
});
