// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findAuthClientImports } from "../../../scripts/lib/architecture/auth-client";
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const AUTH_SETUP = "src/shared/lib/auth/index.ts";

const FILE = "src/features/x/services/a.ts";
const LINE_2_REPORTED =
  'src/features/x/services/a.ts:2 can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.';

const onLine2 = (...rows: string[]) =>
  ["export const a = 1;", ...rows].join("\n");

function check(files: Record<string, string>): string[] {
  return findAuthClientImports({
    files: new Map(Object.entries(files)),
    allowed: [AUTH_SETUP],
  });
}

describe("a file that can reach authPrisma", () => {
  it.each([
    ["a named import", 'import { authPrisma } from "@/shared/lib/prisma";'],
    [
      "a named import next to prisma",
      'import { authPrisma, prisma } from "@/shared/lib/prisma";',
    ],
    [
      "an import under another name",
      'import { authPrisma as prisma } from "@/shared/lib/prisma";',
    ],
    [
      "an import of the whole module",
      'import * as database from "@/shared/lib/prisma";',
    ],
    [
      "a relative path",
      'import { authPrisma } from "../../../shared/lib/prisma";',
    ],
    [
      "a path with an extension",
      'import { authPrisma } from "@/shared/lib/prisma.ts";',
    ],
    ["a re-export", 'export { authPrisma } from "@/shared/lib/prisma";'],
    [
      "a re-export under another name",
      'export { authPrisma as db } from "@/shared/lib/prisma";',
    ],
    ["a re-export of everything", 'export * from "@/shared/lib/prisma";'],
    [
      "a re-export of everything as a name",
      'export * as database from "@/shared/lib/prisma";',
    ],
    [
      "a destructured dynamic import",
      'export const b = async () => { const { authPrisma } = await import("@/shared/lib/prisma"); return authPrisma; };',
    ],
    [
      "a dynamic import destructured under another name",
      'export const b = async () => { const { authPrisma: db } = await import("@/shared/lib/prisma"); return db; };',
    ],
    [
      "a dynamic import destructured by a name in quotes",
      'export const b = async () => { const { "authPrisma": client } = await import("@/shared/lib/prisma"); return client; };',
    ],
    [
      "a dynamic import destructured by a name in brackets",
      'export const b = async () => { const { ["authPrisma"]: client } = await import("@/shared/lib/prisma"); return client; };',
    ],
    [
      "a dynamic import destructured by a computed name",
      'export const b = async (name: Name) => { const { [name]: client } = await import("@/shared/lib/prisma"); return client; };',
    ],
    [
      "the rest of a destructured dynamic import",
      'export const b = async () => { const { prisma, ...others } = await import("@/shared/lib/prisma"); return [prisma, others]; };',
    ],
    [
      "a property of a dynamic import",
      'export const b = async () => (await import("@/shared/lib/prisma")).authPrisma;',
    ],
    [
      "a dynamic import kept whole",
      'export const b = async () => { const database = await import("@/shared/lib/prisma"); return database.authPrisma; };',
    ],
    [
      "a dynamic import given to then",
      'export const b = () => import("@/shared/lib/prisma").then((database) => database.authPrisma);',
    ],
  ])("through %s is reported with the line of the import", (_name, source) => {
    expect(check({ [FILE]: onLine2(source) })).toEqual([LINE_2_REPORTED]);
  });

  it("is reported at the start of an import over several lines", () => {
    expect(
      check({
        [FILE]: onLine2(
          "import {",
          "  prisma,",
          "  authPrisma,",
          '} from "@/shared/lib/prisma";',
        ),
      }),
    ).toEqual([LINE_2_REPORTED]);
  });

  it("is reported next to other code of the auth folder", () => {
    expect(
      check({
        "src/shared/lib/auth/signup-undo.ts": onLine2(
          'import { authPrisma } from "../prisma";',
        ),
      }),
    ).toEqual([
      'src/shared/lib/auth/signup-undo.ts:2 can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.',
    ]);
  });

  it("is reported in a script", () => {
    expect(
      check({
        "scripts/fix-members.ts": onLine2(
          'import { authPrisma } from "../src/shared/lib/prisma";',
        ),
      }),
    ).toEqual([
      'scripts/fix-members.ts:2 can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.',
    ]);
  });
});

describe("a file that cannot reach authPrisma", () => {
  it.each([
    ["the guarded client", 'import { prisma } from "@/shared/lib/prisma";'],
    [
      "a dynamic import of the guarded client",
      'export const b = async () => { const { prisma } = await import("@/shared/lib/prisma"); return prisma; };',
    ],
    [
      "a dynamic import of the guarded client under another name",
      'export const b = async () => { const { prisma: client } = await import("@/shared/lib/prisma"); return client; };',
    ],
    [
      "a dynamic import of the guarded client by a name in quotes",
      'export const b = async () => { const { "prisma": authPrisma } = await import("@/shared/lib/prisma"); return authPrisma; };',
    ],
    [
      "the guarded client as a property of a dynamic import",
      'export const b = async () => (await import("@/shared/lib/prisma")).prisma;',
    ],
    ["a type import", 'import type { authPrisma } from "@/shared/lib/prisma";'],
    [
      "an inline type import",
      'import { type authPrisma, prisma } from "@/shared/lib/prisma";',
    ],
    [
      "the same name from another module",
      'import { authPrisma } from "./fake-client";',
    ],
    [
      "the same names from another module",
      'import { authPrisma, prisma } from "./fake-client";',
    ],
    [
      "a re-export of the same names from another module",
      'export { authPrisma, prisma } from "./fake-client";',
    ],
    [
      "an export of its own authPrisma",
      'import { prisma } from "@/shared/lib/prisma";\nconst authPrisma = wrap(prisma);\nexport { authPrisma };',
    ],
    [
      "a re-export of the guarded client",
      'export { prisma } from "@/shared/lib/prisma";',
    ],
    [
      "a type re-export",
      'export type { authPrisma } from "@/shared/lib/prisma";',
    ],
    [
      "a comment and a string",
      '// import { authPrisma } from "@/shared/lib/prisma";\nexport const b = "authPrisma";',
    ],
  ])("with %s passes", (_name, source) => {
    expect(check({ [FILE]: onLine2(source) })).toEqual([]);
  });

  it.each([
    "src/shared/lib/auth/__tests__/auth-fixture.ts",
    "src/shared/lib/auth-prisma.integration.test.ts",
    "src/test/integration/database.ts",
    "src/generated/client.ts",
    "src/server-registry.generated.ts",
  ])("%s is a test or a generated file and passes", (file) => {
    expect(
      check({
        [file]: onLine2('import { authPrisma } from "@/shared/lib/prisma";'),
      }),
    ).toEqual([]);
  });
});

describe("the better-auth setup", () => {
  it.each([
    ["import", ""],
    ["export", "export { authPrisma as db };"],
    ["export by default", "export default authPrisma;"],
  ])("may %s authPrisma", (_name, more) => {
    expect(
      check({
        [AUTH_SETUP]: onLine2(
          'import { authPrisma, prisma } from "@/shared/lib/prisma";',
          more,
        ),
      }),
    ).toEqual([]);
  });

  it.each([
    ["by default", "export default authPrisma;"],
    ["as a constant", "export const db = authPrisma;"],
  ])(
    "is the only one: another file that exports it %s is reported at its import",
    (_name, more) => {
      expect(
        check({
          [FILE]: onLine2(
            'import { authPrisma } from "@/shared/lib/prisma";',
            more,
          ),
        }),
      ).toEqual([LINE_2_REPORTED]);
    },
  );
});

describe("this repository", () => {
  const files = readSourceMap(repoRoot, ["src", "scripts"]);

  it("gives authPrisma to the better-auth setup only", () => {
    expect(findAuthClientImports({ files, allowed: [AUTH_SETUP] })).toEqual([]);
  });

  it("is seen by the check: the setup itself is reported when it is not allowed", () => {
    const reported = findAuthClientImports({ files, allowed: [] });

    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatch(/^src\/shared\/lib\/auth\/index\.ts:\d+ /);
  });
});
