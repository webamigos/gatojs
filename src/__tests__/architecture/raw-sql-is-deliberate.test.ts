// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findUnscopedRawSql } from "../../../scripts/lib/architecture/raw-sql";
import { readTenantGuardExceptions } from "../../../scripts/lib/architecture/tenant-guard-exceptions";
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const PROJECT_FILE = path.join(repoRoot, "tenant-guard.project.json");

const SHIPPED_EXCEPTIONS = new Map([
  ["src/app/api/healthcheck/route.ts", "connection check, reads no table"],
]);

const FILE = "src/features/x/services/a.ts";
const LINE_3_REPORTED =
  "src/features/x/services/a.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.";

const lines = (...rows: string[]) => rows.join("\n");

const IMPORT_PRISMA = 'import { prisma } from "@/shared/lib/prisma";';
const IMPORT_EXIT =
  'import { withoutTenantScope } from "@/shared/lib/tenant-scope";';

const onLine3 = (statement: string) =>
  lines(
    IMPORT_PRISMA,
    "export async function read(tx: Tx) {",
    `  ${statement}`,
    "}",
  );

function check(
  files: Record<string, string>,
  exceptions: Record<string, string> = {},
): string[] {
  return findUnscopedRawSql({
    files: new Map(Object.entries(files)),
    exceptions: new Map(Object.entries(exceptions)),
  });
}

const RAW = onLine3("return prisma.$queryRaw`SELECT 1`;");

describe("raw SQL outside an exit", () => {
  it.each([
    ["$queryRaw as a tagged template", "return prisma.$queryRaw`SELECT 1`;"],
    [
      "$queryRaw with a row type",
      "return prisma.$queryRaw<{ id: string }[]>`SELECT 1`;",
    ],
    ["$queryRaw as a call", "return prisma.$queryRaw(Prisma.sql`SELECT 1`);"],
    [
      "$executeRaw as a tagged template",
      "await prisma.$executeRaw`DELETE FROM x`;",
    ],
    [
      "$executeRaw as a call",
      "await prisma.$executeRaw(Prisma.sql`DELETE FROM x`);",
    ],
    ["$queryRawUnsafe", 'return prisma.$queryRawUnsafe("SELECT 1");'],
    ["$executeRawUnsafe", 'await prisma.$executeRawUnsafe("DELETE FROM x");'],
    ["$queryRawTyped", "return prisma.$queryRawTyped(readThings());"],
    ["a transaction client", "return tx.$queryRaw`SELECT 1`;"],
    ["a name in brackets", 'return prisma["$queryRaw"]`SELECT 1`;'],
  ])("through %s is reported with its line", (_name, statement) => {
    expect(check({ [FILE]: onLine3(statement) })).toEqual([LINE_3_REPORTED]);
  });

  it("is reported for every call", () => {
    expect(
      check({
        [FILE]: lines(
          IMPORT_PRISMA,
          "export const a = () => prisma.$queryRaw`SELECT 1`;",
          "export const b = () => prisma.$executeRaw`DELETE FROM x`;",
        ),
      }),
    ).toEqual([
      "src/features/x/services/a.ts:2 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
      LINE_3_REPORTED,
    ]);
  });

  it("in a comment, a string and a type is not a call", () => {
    expect(
      check({
        [FILE]: lines(
          "// prisma.$queryRaw`SELECT 1`",
          'export const label = "prisma.$queryRaw`SELECT 1`";',
          'export type Raw = Pick<Client, "$queryRaw" | "$executeRaw">;',
        ),
      }),
    ).toEqual([]);
  });
});

describe("raw SQL and withoutTenantScope", () => {
  it.each([
    [
      "an arrow function",
      'return withoutTenantScope("x: lock", () => tx.$queryRaw`SELECT 1`);',
    ],
    [
      "a block with other queries",
      'return withoutTenantScope("x: lock", async () => { await tx.x.count(); await tx.$queryRaw`SELECT 1`; });',
    ],
    [
      "a function expression",
      'return withoutTenantScope("x: lock", async function () { return tx.$queryRaw`SELECT 1`; });',
    ],
    [
      "a transaction inside the exit",
      'return withoutTenantScope("x: lock", () => prisma.$transaction((t) => t.$queryRaw`SELECT 1`));',
    ],
  ])("inside %s passes", (_name, statement) => {
    expect(check({ [FILE]: lines(IMPORT_EXIT, onLine3(statement)) })).toEqual(
      [],
    );
  });

  it.each([
    [
      "an exit imported from the file that defines it",
      'import { withoutTenantScope } from "@/shared/lib/tenant-scope/tenant-scope-extension";',
      'return withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`);',
    ],
    [
      "an exit, as the context of the scope that starts there",
      'import { runInRequestOrganization, withoutTenantScope } from "@/shared/lib/tenant-scope";',
      'return withoutTenantScope("x", async () => runInRequestOrganization(first(await tx.$queryRaw`SELECT 1`), () => tx.x.count()));',
    ],
    [
      "an exit, as the organization to lock",
      'import { lockForOrganization, withoutTenantScope } from "@/shared/lib/tenant-scope";',
      'return withoutTenantScope("x", async () => lockForOrganization(tx, first(await tx.$queryRaw`SELECT 1`), "x"));',
    ],
  ])("inside %s, passes", (_name, imports, statement) => {
    expect(check({ [FILE]: lines(imports, onLine3(statement)) })).toEqual([]);
  });

  it("after the exit is reported", () => {
    expect(
      check({
        [FILE]: lines(
          IMPORT_EXIT,
          "export async function read(tx: Tx) {",
          '  await withoutTenantScope("x", () => tx.x.count()); return tx.$queryRaw`SELECT 1`;',
          "}",
        ),
      }),
    ).toEqual([LINE_3_REPORTED]);
  });

  it("in the arguments of the exit, but not in its callback, is reported", () => {
    expect(
      check({
        [FILE]: lines(
          IMPORT_EXIT,
          "export async function read(tx: Tx) {",
          "  return withoutTenantScope(String(await tx.$queryRaw`SELECT 1`), () => tx.x.count());",
          "}",
        ),
      }),
    ).toEqual([LINE_3_REPORTED]);
  });

  it("in a callback of another function is reported", () => {
    expect(
      check({
        [FILE]: onLine3(
          'return withRetry("x: lock", () => tx.$queryRaw`SELECT 1`);',
        ),
      }),
    ).toEqual([LINE_3_REPORTED]);
  });

  it.each([
    ["runInRequestOrganization", "b"],
    ["runInOrganizationScope", "b.organizationId"],
  ])(
    "in %s inside the exit is reported, because that scope ends the exit",
    (scope, argument) => {
      expect(
        check({
          [FILE]: lines(
            `import { ${scope}, withoutTenantScope } from "@/shared/lib/tenant-scope";`,
            "export async function read(tx: Tx) {",
            `  return withoutTenantScope("x", () => ${scope}(${argument}, () => tx.$queryRaw\`SELECT 1\`));`,
            "}",
          ),
        }),
      ).toEqual([LINE_3_REPORTED]);
    },
  );

  it("in the callback of runForOrganization, its last argument, is reported inside the exit, because that scope ends it", () => {
    expect(
      check({
        [FILE]: lines(
          'import { runForOrganization, withoutTenantScope } from "@/shared/lib/tenant-scope";',
          "export async function read(tx: Tx, id: string) {",
          '  return withoutTenantScope("x", () => runForOrganization(id, "x: b", () => tx.$queryRaw`SELECT 1`));',
          "}",
        ),
      }),
    ).toEqual([LINE_3_REPORTED]);
  });

  it.each([
    [
      "the organization id of runForOrganization inside the exit",
      'return withoutTenantScope("x", async () => runForOrganization(first(await tx.$queryRaw`SELECT 1`), "x: b", () => tx.x.count()));',
    ],
    [
      "the reason of runForOrganization inside the exit",
      'return withoutTenantScope("x", async () => runForOrganization(id, first(await tx.$queryRaw`SELECT 1`), () => tx.x.count()));',
    ],
    [
      "the exit itself, next to runForOrganization",
      'return withoutTenantScope("x", async () => { await runForOrganization(id, "x: b", () => tx.x.count()); return tx.$queryRaw`SELECT 1`; });',
    ],
    [
      "an exit opened in the callback of runForOrganization",
      'return runForOrganization(id, "x: b", () => withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`));',
    ],
  ])("in %s passes", (_name, statement) => {
    expect(
      check({
        [FILE]: lines(
          'import { runForOrganization, withoutTenantScope } from "@/shared/lib/tenant-scope";',
          onLine3(statement),
        ),
      }),
    ).toEqual([]);
  });

  it("in an exit of the same name from another module is reported", () => {
    expect(
      check({
        [FILE]: lines(
          'import { withoutTenantScope } from "@/features/x/services/tenant";',
          "export async function read(tx: Tx) {",
          '  return withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`);',
          "}",
        ),
      }),
    ).toEqual([LINE_3_REPORTED]);
  });
});

describe("raw SQL and an import of the whole tenant-scope module", () => {
  const IMPORT_MODULE =
    'import * as tenantScope from "@/shared/lib/tenant-scope";';
  const reading = (imports: string, statement: string) => ({
    [FILE]: lines(
      imports,
      "export async function read(tx: Tx, context: Context, helper: Helper) {",
      `  ${statement}`,
      "}",
    ),
  });

  it.each([
    [
      "the exit as a property",
      'return tenantScope.withoutTenantScope("x: lock", () => tx.$queryRaw`SELECT 1`);',
    ],
    [
      "the exit in brackets",
      'return tenantScope["withoutTenantScope"]("x: lock", () => tx.$queryRaw`SELECT 1`);',
    ],
  ])("inside %s passes", (_name, statement) => {
    expect(check(reading(IMPORT_MODULE, statement))).toEqual([]);
  });

  it.each([
    [
      "runInRequestOrganization inside the exit",
      IMPORT_MODULE,
      'return tenantScope.withoutTenantScope("x", () => tenantScope.runInRequestOrganization(context, () => tx.$queryRaw`SELECT 1`));',
    ],
    [
      "runInRequestOrganization inside an exit imported by name",
      `${IMPORT_EXIT} ${IMPORT_MODULE}`,
      'return withoutTenantScope("x", () => tenantScope.runInRequestOrganization(context, () => tx.$queryRaw`SELECT 1`));',
    ],
    [
      "runForOrganization in brackets inside the exit",
      IMPORT_MODULE,
      'return tenantScope.withoutTenantScope("x", () => tenantScope["runForOrganization"]("b", "x: b", () => tx.$queryRaw`SELECT 1`));',
    ],
    [
      "a method of the same name on another object",
      IMPORT_MODULE,
      'return helper.withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`);',
    ],
    [
      "a method of the same name on another module",
      'import * as tenantScope from "@/features/x/services/tenant";',
      'return tenantScope.withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`);',
    ],
    [
      "another function of the module",
      IMPORT_MODULE,
      'return tenantScope.isTenantScoped("x", () => tx.$queryRaw`SELECT 1`);',
    ],
  ])("in %s is reported", (_name, imports, statement) => {
    expect(check(reading(imports, statement))).toEqual([LINE_3_REPORTED]);
  });
});

describe("where raw SQL is allowed", () => {
  it.each([
    "src/features/jobs/outbox/relay.ts",
    "src/test/integration/database.ts",
    "src/shared/lib/tenant-scope/organization-lock.ts",
    "src/features/x/__tests__/rows-fixture.ts",
    "src/features/x/a.integration.test.ts",
  ])("%s passes", (file) => {
    expect(check({ [file]: RAW })).toEqual([]);
  });

  it.each([
    [
      "src/features/jobs/services/x.ts",
      "src/features/jobs/services/x.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
    ],
    [
      "src/features/jobs/outbox-report.ts",
      "src/features/jobs/outbox-report.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
    ],
    [
      "src/shared/lib/commands/lock.ts",
      "src/shared/lib/commands/lock.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
    ],
    [
      "src/app/x/page.tsx",
      "src/app/x/page.tsx:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
    ],
  ])("%s is not one of these places", (file, message) => {
    expect(check({ [file]: RAW })).toEqual([message]);
  });
});

describe("an exception for raw SQL", () => {
  const STALE =
    'tenant-guard.project.json: rawSql["src/features/x/services/a.ts"] is stale. Remove the entry.';

  it("with a reason covers its file and no other", () => {
    expect(
      check(
        { [FILE]: RAW, "src/features/x/services/b.ts": RAW },
        { [FILE]: "reads no table" },
      ),
    ).toEqual([
      "src/features/x/services/b.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.",
    ]);
  });

  it.each(["", "  "])("with the empty reason %j is refused", (reason) => {
    expect(check({ [FILE]: RAW }, { [FILE]: reason })).toEqual([
      'tenant-guard.project.json: rawSql["src/features/x/services/a.ts"] needs a reason',
    ]);
  });

  it("for a file whose raw SQL is inside an exit is stale", () => {
    expect(
      check(
        {
          [FILE]: lines(
            IMPORT_EXIT,
            onLine3(
              'return withoutTenantScope("x", () => tx.$queryRaw`SELECT 1`);',
            ),
          ),
        },
        { [FILE]: "reads no table" },
      ),
    ).toEqual([STALE]);
  });

  it("for a file that is gone is stale", () => {
    expect(check({}, { [FILE]: "reads no table" })).toEqual([STALE]);
  });
});

describe("an exception that GatoJS ships", () => {
  const HEALTHCHECK = "src/app/api/healthcheck/route.ts";
  const shippedExceptions = new Map([
    [HEALTHCHECK, "connection check, reads no table"],
  ]);
  const STALE_PROJECT_ENTRY =
    'tenant-guard.project.json: rawSql["src/features/x/services/a.ts"] is stale. Remove the entry.';

  const checkShipped = (
    files: Record<string, string>,
    exceptions: Record<string, string> = {},
  ) =>
    findUnscopedRawSql({
      files: new Map(Object.entries(files)),
      exceptions: new Map(Object.entries(exceptions)),
      shippedExceptions,
    });

  it("covers its file", () => {
    expect(checkShipped({ [HEALTHCHECK]: RAW })).toEqual([]);
  });

  it("covers no other file", () => {
    expect(checkShipped({ [HEALTHCHECK]: RAW, [FILE]: RAW })).toEqual([
      LINE_3_REPORTED,
    ]);
  });

  it.each([
    ["is gone", {}],
    [
      "runs its query in an exit",
      {
        [HEALTHCHECK]: lines(
          IMPORT_EXIT,
          onLine3(
            'return withoutTenantScope("ping", () => tx.$queryRaw`SELECT 1`);',
          ),
        ),
      },
    ],
  ])("may be unused, when its file %s", (_name, files) => {
    expect(checkShipped(files)).toEqual([]);
  });

  it("does not hide a stale entry of the project", () => {
    expect(checkShipped({}, { [FILE]: "reads no table" })).toEqual([
      STALE_PROJECT_ENTRY,
    ]);
  });
});

describe("this repository", () => {
  it("runs raw SQL only inside an exit, or with a reason", () => {
    const project = readTenantGuardExceptions(
      fs.existsSync(PROJECT_FILE)
        ? fs.readFileSync(PROJECT_FILE, "utf8")
        : null,
    );

    expect([
      ...project.problems,
      ...findUnscopedRawSql({
        files: readSourceMap(repoRoot, ["src"]),
        exceptions: project.rawSql,
        shippedExceptions: SHIPPED_EXCEPTIONS,
      }),
    ]).toEqual([]);
  });
});
