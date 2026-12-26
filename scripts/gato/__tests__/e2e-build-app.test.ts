// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const FIXTURE = "packages/gato-cli/src/__tests__/fixtures/requests-module";

const RECORDER = `#!/usr/bin/env bash
requests=missing
if [ -f prisma/schema/requests.prisma ] &&
  [ -f src/features/requests/module.ts ] &&
  grep -q '"requests"' .gato/state.json; then
  requests=ready
fi
echo "$(basename "$PWD") $(basename "$0") $* requests=$requests" >> "$CALLS_FILE"
case "$*" in
  "run build") mkdir -p .next/static ;;
  "playwright test"*)
    echo "schema=\${E2E_PRISMA_SCHEMA:-} server=\${E2E_SERVER_ENTRY:-}" >> "$CALLS_FILE" ;;
esac
`;

let directory: string;
let root: string;
let status: number | null;
let stderr: string;
let calls: string[];

function readFixture(file: string): string {
  return readFileSync(path.join(repoRoot, FIXTURE, file), "utf8");
}

function readBuilt(file: string): string {
  return readFileSync(path.join(root, ".e2e-build", file), "utf8");
}

beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), "e2e-build-app-"));
  root = path.join(directory, "repository");
  const bin = path.join(directory, "bin");
  const callsFile = path.join(directory, "calls");
  for (const entry of [
    ".gato/state.json",
    "prisma/schema",
    "scripts/gato/e2e",
    "src/test/fixtures/signup-module",
    FIXTURE,
  ]) {
    cpSync(path.join(repoRoot, entry), path.join(root, entry), {
      recursive: true,
    });
  }
  mkdirSync(path.join(root, "node_modules"));
  mkdirSync(bin);
  for (const command of ["npm", "npx"]) {
    writeFileSync(path.join(bin, command), RECORDER, { mode: 0o755 });
  }
  ({ status, stderr } = spawnSync(
    process.execPath,
    [path.join(root, "scripts/gato/e2e/build-app.mjs"), "requests"],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        CALLS_FILE: callsFile,
        E2E_PRISMA_SCHEMA: "",
      },
    },
  ));
  calls = readFileSync(callsFile, "utf8").split("\n").filter(Boolean);
});

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("build-app.mjs", () => {
  it("succeeds", () => {
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  });

  it("copies the requests fixture with its pages and its Prisma file", () => {
    for (const file of [
      "prisma/schema/requests.prisma",
      "src/features/requests/module.ts",
      "src/app/[locale]/(app)/requests/page.tsx",
    ]) {
      expect(existsSync(path.join(root, ".e2e-build", file))).toBe(true);
      expect(readBuilt(file)).toBe(readFixture(file));
    }
  });

  it("registers requests next to the fixture with the sign-up fields", () => {
    const { projectModules } = JSON.parse(readBuilt(".gato/state.json")) as {
      projectModules: Record<string, { manifest: unknown }>;
    };

    expect(Object.keys(projectModules).sort()).toEqual(["fixture", "requests"]);
    expect(projectModules.requests?.manifest).toEqual(
      JSON.parse(readFixture("manifest.json")),
    );
  });

  it("generates the registry, then the Prisma client, then builds, all with requests in place", () => {
    expect(calls.filter((call) => call.startsWith(".e2e-build "))).toEqual([
      ".e2e-build npm run gato -- generate requests=ready",
      ".e2e-build npx prisma generate requests=ready",
      ".e2e-build npm run build requests=ready",
    ]);
  });

  it("runs Playwright in the repository with the schema and the server of the build", () => {
    expect(calls.slice(-2)).toEqual([
      "repository npx playwright test requests requests=missing",
      "schema=.e2e-build/prisma/schema server=.e2e-build/.next/standalone/.e2e-build/server.js",
    ]);
  });

  it("leaves the schema and the state of the repository alone", () => {
    expect(existsSync(path.join(root, "prisma/schema/requests.prisma"))).toBe(
      false,
    );
    expect(readFileSync(path.join(root, ".gato/state.json"), "utf8")).toBe(
      readFileSync(path.join(repoRoot, ".gato/state.json"), "utf8"),
    );
  });
});
