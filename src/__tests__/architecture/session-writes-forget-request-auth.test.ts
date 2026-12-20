// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SESSION_WRITES = [
  "setActiveOrganization",
  "impersonateUser",
  "stopImpersonating",
  "revokeUserSessions",
  "revokeSessions",
  "acceptInvitation",
];

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const TEST_FILE = /\.(test|spec)\.[^.]+$/;

function sourceFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" || entry.name === "node_modules"
        ? []
        : sourceFiles(full);
    }
    return SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)
      ? [full]
      : [];
  });
}

function callsSessionWrite(source: string): boolean {
  const pattern = new RegExp(
    `\\bauth\\s*\\.\\s*api\\s*\\.\\s*(${SESSION_WRITES.join("|")})\\s*\\(`,
  );
  return pattern.test(source);
}

const PRISMA_SESSION_WRITES = new Set([
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
]);
const CURRENT_SESSION_FIELDS = new Set([
  "activeOrganizationId",
  "impersonatedBy",
]);
const WRITTEN_VALUE_KEYS = new Set(["data", "update", "create"]);

function scriptKindOf(file: string): ts.ScriptKind {
  if (file.endsWith(".tsx")) {
    return ts.ScriptKind.TSX;
  }
  if (file.endsWith(".jsx")) {
    return ts.ScriptKind.JSX;
  }
  return /\.(js|mjs|cjs)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

function literalPropertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name)
    ? name.text
    : undefined;
}

function mayWriteCurrentSessionField(value: ts.Expression): boolean {
  if (!ts.isObjectLiteralExpression(value)) {
    return true;
  }
  return value.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) {
      return true;
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      return CURRENT_SESSION_FIELDS.has(property.name.text);
    }
    if (ts.isPropertyAssignment(property)) {
      const name = literalPropertyName(property.name);
      return name === undefined || CURRENT_SESSION_FIELDS.has(name);
    }
    return false;
  });
}

function argumentWritesCurrentSessionField(argument: ts.Expression): boolean {
  if (!ts.isObjectLiteralExpression(argument)) {
    return true;
  }
  return argument.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) {
      return true;
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      return WRITTEN_VALUE_KEYS.has(property.name.text);
    }
    if (!ts.isPropertyAssignment(property)) {
      return false;
    }
    const name = literalPropertyName(property.name);
    return (
      name !== undefined &&
      WRITTEN_VALUE_KEYS.has(name) &&
      mayWriteCurrentSessionField(property.initializer)
    );
  });
}

function isPrismaSessionWrite(call: ts.CallExpression): boolean {
  const callee = call.expression;
  return (
    ts.isPropertyAccessExpression(callee) &&
    PRISMA_SESSION_WRITES.has(callee.name.text) &&
    ts.isPropertyAccessExpression(callee.expression) &&
    callee.expression.name.text === "session"
  );
}

function writesCurrentSessionThroughPrisma(
  source: string,
  file: string,
): boolean {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(file),
  );
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) {
      return;
    }
    if (
      ts.isCallExpression(node) &&
      isPrismaSessionWrite(node) &&
      node.arguments.some(argumentWritesCurrentSessionField)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function callsForgetRequestAuth(source: string): boolean {
  return /\bforgetRequestAuth\s*\(\s*\)/.test(source);
}

function sessionWritesWithoutForget(root: string): string[] {
  return sourceFiles(path.join(root, "src"))
    .filter((file) => {
      const source = fs.readFileSync(file, "utf8");
      return (
        (callsSessionWrite(source) ||
          writesCurrentSessionThroughPrisma(source, file)) &&
        !callsForgetRequestAuth(source)
      );
    })
    .map((file) => path.relative(root, file).split(path.sep).join("/"))
    .sort();
}

function fixtureRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "session-writes-"));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

const FORGET_IMPORT =
  'import { forgetRequestAuth } from "@/shared/lib/auth/request-auth";\n';

describe("server code that changes the current session forgets the request auth", () => {
  it("every file under src calling a session-changing auth.api method or writing activeOrganizationId or impersonatedBy through Prisma also calls forgetRequestAuth()", () => {
    expect(sessionWritesWithoutForget(repoRoot)).toEqual([]);
  });

  it.each([
    "setActiveOrganization",
    "impersonateUser",
    "stopImpersonating",
    "revokeUserSessions",
    "revokeSessions",
    "acceptInvitation",
  ])(
    "the detector reports a file calling auth.api.%s without forgetRequestAuth",
    (method) => {
      const root = fixtureRoot({
        "src/features/teams/services/commands/switch-command.ts": `export async function run() {\n  await auth.api.${method}({ headers: new Headers() });\n}\n`,
      });

      expect(sessionWritesWithoutForget(root)).toEqual([
        "src/features/teams/services/commands/switch-command.ts",
      ]);
    },
  );

  it("the detector reports a call split over lines", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts":
        "export async function run() {\n  await auth.api\n    .setActiveOrganization({ body: {} });\n}\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/features/teams/switch.ts",
    ]);
  });

  it("the detector reports a file that imports forgetRequestAuth but never calls it", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts": `${FORGET_IMPORT}export async function run() {\n  await auth.api.impersonateUser({ body: {} });\n}\n`,
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/features/teams/switch.ts",
    ]);
  });

  it("the detector accepts a file that calls forgetRequestAuth()", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts": `${FORGET_IMPORT}export async function run() {\n  try {\n    await auth.api.setActiveOrganization({ body: {} });\n  } finally {\n    forgetRequestAuth();\n  }\n}\n`,
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector accepts an acceptInvitation followed by forgetRequestAuth() in a finally", () => {
    const root = fixtureRoot({
      "src/features/organizations/services/commands/accept.ts": `${FORGET_IMPORT}export async function run() {\n  try {\n    return await auth.api.acceptInvitation({ body: { invitationId } });\n  } finally {\n    forgetRequestAuth();\n  }\n}\n`,
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector ignores the better-auth client, other auth.api methods and test files", () => {
    const root = fixtureRoot({
      "src/features/users/components/banner.tsx":
        "export async function stop() {\n  await authClient.admin.stopImpersonating();\n}\n",
      "src/features/users/services/read.ts":
        "export async function read() {\n  return auth.api.getSession({ headers: new Headers() });\n}\n",
      "src/features/users/services/commands/revoke-user-sessions-command.ts":
        'const revokeUserSessions = defineCommand({ key: "users.revoke" });\n',
      "src/features/users/__tests__/switch.test.ts":
        "await auth.api.setActiveOrganization({ body: {} });\n",
      "src/features/users/switch.spec.ts":
        "await auth.api.impersonateUser({ body: {} });\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector reports every offending file in path order", () => {
    const root = fixtureRoot({
      "src/b/second.ts": "await auth.api.revokeSessions({});\n",
      "src/a/first.ts": "await auth.api.stopImpersonating({});\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/a/first.ts",
      "src/b/second.ts",
    ]);
  });

  it.each([
    [
      "prisma.session.update setting activeOrganizationId",
      "await prisma.session.update({ where: { id }, data: { activeOrganizationId: organizationId } });",
    ],
    [
      "prisma.session.updateMany setting impersonatedBy",
      "await prisma.session.updateMany({ where: { id }, data: { impersonatedBy: null } });",
    ],
    [
      "tx.session.update setting activeOrganizationId",
      "await prisma.$transaction(async (tx) => {\n    await tx.session.update({ where: { id }, data: { activeOrganizationId: null } });\n  });",
    ],
    [
      "tx.session.updateMany setting impersonatedBy",
      "await db.$transaction(async (tx) => tx.session.updateMany({ where: { id }, data: { impersonatedBy: actorId } }));",
    ],
    [
      "prisma.session.upsert setting activeOrganizationId in update",
      "await prisma.session.upsert({ where: { id }, update: { activeOrganizationId }, create: { id, token } });",
    ],
    [
      "prisma.session.upsert setting impersonatedBy in create",
      "await prisma.session.upsert({ where: { id }, update: {}, create: { id, token, impersonatedBy: actorId } });",
    ],
    [
      "a quoted activeOrganizationId key",
      'await prisma.session.update({ where: { id }, data: { "activeOrganizationId": organizationId } });',
    ],
    [
      "data spread from another object",
      "await prisma.session.update({ where: { id }, data: { ...patch } });",
    ],
    [
      "data passed as a variable",
      "await prisma.session.update({ where: { id }, data: patch });",
    ],
    [
      "a shorthand data property",
      "const data = { activeOrganizationId: organizationId };\n  await prisma.session.update({ where: { id }, data });",
    ],
    [
      "a shorthand data property on a transaction client",
      "const data = { impersonatedBy: null };\n  await prisma.$transaction((tx) => tx.session.updateMany({ where: { id }, data }));",
    ],
    [
      "a shorthand update property in an upsert",
      "const update = { activeOrganizationId };\n  await prisma.session.upsert({ where: { id }, update, create: { id, token } });",
    ],
    [
      "a shorthand create property in an upsert",
      "const create = { id, token, impersonatedBy: actorId };\n  await prisma.session.upsert({ where: { id }, update: {}, create });",
    ],
    [
      "the whole argument passed as a variable",
      "await prisma.session.updateMany(write);",
    ],
  ])(
    "the detector reports a file with %s and no forgetRequestAuth",
    (_label, statement) => {
      const root = fixtureRoot({
        "src/features/teams/services/commands/switch-command.ts": `export async function run() {\n  ${statement}\n}\n`,
      });

      expect(sessionWritesWithoutForget(root)).toEqual([
        "src/features/teams/services/commands/switch-command.ts",
      ]);
    },
  );

  it("the detector reports a Prisma session write split over lines", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts":
        "export async function run() {\n  await prisma\n    .session\n    .update({\n      where: { id },\n      data: {\n        activeOrganizationId: organizationId,\n      },\n    });\n}\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/features/teams/switch.ts",
    ]);
  });

  it("the detector reports a Prisma session write in a file that imports forgetRequestAuth but never calls it", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts": `${FORGET_IMPORT}export async function run() {\n  await prisma.session.update({ where: { id }, data: { activeOrganizationId: organizationId } });\n}\n`,
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/features/teams/switch.ts",
    ]);
  });

  it("the detector accepts a Prisma session write in a file that calls forgetRequestAuth()", () => {
    const root = fixtureRoot({
      "src/features/teams/switch.ts": `${FORGET_IMPORT}export async function run() {\n  try {\n    await prisma.session.update({ where: { id }, data: { activeOrganizationId: organizationId } });\n  } finally {\n    forgetRequestAuth();\n  }\n}\n`,
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector ignores a shorthand where property next to data that writes other fields", () => {
    const root = fixtureRoot({
      "src/features/users/services/commands/extend.ts":
        "export async function extend(where: { activeOrganizationId: string }) {\n  await prisma.session.updateMany({ where, data: { expiresAt: new Date(0) } });\n  await prisma.session.deleteMany({ where });\n}\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector ignores session deletes of other users, writes of other fields, other models, reads, creates, comments and test files", () => {
    const root = fixtureRoot({
      "src/features/users/services/commands/account-write.ts":
        "export async function purge(userId: string) {\n  await prisma.session.deleteMany({ where: { userId } });\n  await prisma.$transaction(async (tx) => {\n    await tx.session.deleteMany({ where: { userId } });\n  });\n}\n",
      "src/features/users/services/commands/revoke.ts":
        "export async function revoke(id: string) {\n  await prisma.session.delete({ where: { id } });\n  await prisma.session.deleteMany({ where: { activeOrganizationId: id } });\n}\n",
      "src/features/users/services/commands/extend.ts":
        "export async function extend(id: string) {\n  await prisma.session.update({ where: { id }, data: { expiresAt: new Date(0) } });\n  await prisma.session.updateMany({ where: { activeOrganizationId: id, impersonatedBy: null }, data: { updatedAt: new Date(0) } });\n}\n",
      "src/features/teams/services/commands/member.ts":
        "export async function move(id: string) {\n  await prisma.member.update({ where: { id }, data: { activeOrganizationId: id } });\n  await prisma.user.updateMany({ where: { id }, data: { impersonatedBy: null } });\n}\n",
      "src/features/teams/services/queries/read.ts":
        "export async function read(id: string) {\n  return prisma.session.findFirst({ where: { id }, select: { activeOrganizationId: true } });\n}\n",
      "src/test/integration/database.ts":
        "export async function seed(id: string) {\n  return prisma.session.create({ data: { id, activeOrganizationId: id } });\n}\n",
      "src/features/teams/notes.ts":
        "// await prisma.session.update({ data: { activeOrganizationId } });\nexport const note = 'prisma.session.update({ data: { impersonatedBy: x } })';\n",
      "src/features/teams/__tests__/switch.ts":
        "await prisma.session.update({ data: { activeOrganizationId } });\n",
      "src/features/teams/switch.test.ts":
        "await prisma.session.update({ data: { activeOrganizationId } });\n",
      "src/features/teams/switch.spec.ts":
        "await tx.session.updateMany({ data: { impersonatedBy: null } });\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([]);
  });

  it("the detector reports Prisma session writes in tsx and mjs files", () => {
    const root = fixtureRoot({
      "src/app/switch.tsx":
        "export async function run() {\n  await prisma.session.update({ where: { id }, data: { activeOrganizationId } });\n  return <div />;\n}\n",
      "src/scripts/switch.mjs":
        "export async function run(tx) {\n  await tx.session.updateMany({ data: { impersonatedBy: null } });\n}\n",
    });

    expect(sessionWritesWithoutForget(root)).toEqual([
      "src/app/switch.tsx",
      "src/scripts/switch.mjs",
    ]);
  });
});
