// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SESSION_WRITES = [
  "setActiveOrganization",
  "impersonateUser",
  "stopImpersonating",
  "revokeUserSessions",
  "revokeSessions",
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

function callsForgetRequestAuth(source: string): boolean {
  return /\bforgetRequestAuth\s*\(\s*\)/.test(source);
}

function sessionWritesWithoutForget(root: string): string[] {
  return sourceFiles(path.join(root, "src"))
    .filter((file) => {
      const source = fs.readFileSync(file, "utf8");
      return callsSessionWrite(source) && !callsForgetRequestAuth(source);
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
  it("every file under src calling a session-changing auth.api method also calls forgetRequestAuth()", () => {
    expect(sessionWritesWithoutForget(repoRoot)).toEqual([]);
  });

  it.each([
    "setActiveOrganization",
    "impersonateUser",
    "stopImpersonating",
    "revokeUserSessions",
    "revokeSessions",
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
});
