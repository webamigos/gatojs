// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SCANNED_DIRECTORIES = ["src", "scripts", "packages"];
const DEFINING_FILE = "src/shared/lib/auth/request-principal.ts";
const ALLOWED_CALLER = "src/app/api/mcp/route.ts";
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const SETS_A_PRINCIPAL =
  /\brunWithRequestPrincipal\b|gatojs\.request-principal/;

function findFilesThatSetAPrincipal(root: string): string[] {
  return SCANNED_DIRECTORIES.flatMap((directory) =>
    listFiles(
      root,
      directory,
      (file) =>
        SOURCE_FILE.test(file) &&
        !TEST_FILE.test(file) &&
        file !== DEFINING_FILE &&
        file !== ALLOWED_CALLER,
    ),
  ).filter((file) => SETS_A_PRINCIPAL.test(readRepoFile(root, file)));
}

describe("the check for files that set a request principal", () => {
  let root: string;

  function write(file: string, content: string) {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "request-principal-"));
    write(DEFINING_FILE, "export function runWithRequestPrincipal() {}");
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("allows the MCP route, tests and readers of the principal", () => {
    const caller =
      'import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";';
    write("src/app/api/mcp/route.ts", caller);
    write("src/shared/lib/auth/__tests__/a.test.ts", caller);
    write("src/features/x/b.spec.tsx", caller);
    write(
      "src/shared/lib/auth/org-context.ts",
      'import { currentRequestPrincipal } from "./request-principal";',
    );

    expect(findFilesThatSetAPrincipal(root)).toEqual([]);
  });

  it.each([
    [
      "src/app/api/other/route.ts",
      'import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";',
    ],
    [
      "src/app/api/mcp/helper.ts",
      'import { runWithRequestPrincipal as run } from "@/shared/lib/auth/request-principal";',
    ],
    [
      "src/shared/lib/index.ts",
      'export { runWithRequestPrincipal } from "./auth/request-principal";',
    ],
    [
      "src/features/x/namespace.tsx",
      'import * as principal from "@/shared/lib/auth/request-principal"; principal.runWithRequestPrincipal(p, fn);',
    ],
    [
      "src/features/x/dynamic.ts",
      'const { runWithRequestPrincipal } = await import("@/shared/lib/auth/request-principal");',
    ],
    [
      "src/features/x/store.ts",
      'globalThis[Symbol.for("gatojs.request-principal")].run(p, fn);',
    ],
    [
      "src/test/act-as.ts",
      'import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";',
    ],
    [
      "scripts/act-as.mjs",
      'import { runWithRequestPrincipal } from "../src/shared/lib/auth/request-principal";',
    ],
  ])("reports %s", (file, content) => {
    write(file, content);

    expect(findFilesThatSetAPrincipal(root)).toEqual([file]);
  });
});

describe("the request principal in this repository", () => {
  it("is defined where the check expects it", () => {
    expect(readRepoFile(repoRoot, DEFINING_FILE)).toMatch(
      /export function runWithRequestPrincipal\b/,
    );
  });

  it("is set only by src/app/api/mcp/route.ts", () => {
    expect(findFilesThatSetAPrincipal(repoRoot)).toEqual([]);
  });
});
