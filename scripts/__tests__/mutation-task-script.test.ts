// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const tsx = path.join(repoRoot, "node_modules/.bin/tsx");
const script = path.join(repoRoot, "scripts/mutation-task.ts");

const TIMEOUT = 120_000;

let dir: string;

function git(...args: string[]) {
  const result = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr);
  }
}

function write(file: string, content: string) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
}

function run(...args: string[]) {
  return spawnSync(tsx, [script, ...args], { cwd: dir, encoding: "utf8" });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mutation-task-"));
  fs.symlinkSync(
    path.join(repoRoot, "node_modules"),
    path.join(dir, "node_modules"),
  );
  write("package.json", '{"name":"tmp","type":"module"}');
  write(
    "vitest.config.ts",
    'export default { test: { include: ["**/*.test.ts"] } };\n',
  );
  write(
    "stryker.config.json",
    JSON.stringify({
      testRunner: "vitest",
      checkers: ["typescript"],
      incremental: true,
      mutate: ["scripts/lib/**/*.ts"],
      ignorePatterns: ["reports", "node_modules"],
      timeoutMS: 15000,
    }),
  );
  write(
    "scripts/lib/x.ts",
    "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
  );
  write(
    "scripts/lib/__tests__/x.test.ts",
    'import { expect, it } from "vitest";\nimport { a } from "../x";\nit("a", () => expect(a).toBe(1));\n',
  );
  write(
    "scripts/lib/__tests__/unrelated.test.ts",
    'import { expect, it } from "vitest";\nit("u", () => expect(1).toBe(1));\n',
  );
  write(".gitignore", "node_modules\nreports\n");
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("mutation-task script", () => {
  it(
    "prints usage and exits 1 when no files are given",
    () => {
      const result = run("--dry-print");
      expect(result.status).toBe(1);
      expect(result.stderr + result.stdout).toContain(
        "Usage: npm run test:mutation:task -- <file>[,<file>…] [--all-lines] [--split <n>]",
      );
    },
    TIMEOUT,
  );

  it(
    "limits mutate to the changed range and tests to the related test file",
    () => {
      write(
        "scripts/lib/x.ts",
        "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n",
      );
      const result = run("scripts/lib/x.ts", "--dry-print");
      expect(result.status).toBe(0);
      const config = JSON.parse(result.stdout);
      expect(config.mutate).toEqual(["scripts/lib/x.ts:2-2"]);
      expect(config.incremental).toBe(false);
      expect(config.checkers).toEqual([]);
      expect(config.force).toBe(true);
      const generated = fs.readFileSync(
        path.join(dir, "reports/mutation-task/vitest.related.config.ts"),
        "utf8",
      );
      expect(generated).toContain("scripts/lib/__tests__/x.test.ts");
      expect(generated).not.toContain("unrelated.test.ts");
    },
    TIMEOUT,
  );

  it(
    "keeps the generated vitest config out of the ignored patterns",
    () => {
      const config = JSON.parse(run("scripts/lib/x.ts", "--dry-print").stdout);
      expect(config.ignorePatterns).toEqual([
        "reports",
        "node_modules",
        "!/reports/mutation-task/vitest.related.config.ts",
      ]);
    },
    TIMEOUT,
  );

  it(
    "gives each project only the related tests matching its own include and drops projects with none",
    () => {
      write(
        "vitest.config.ts",
        'export default { test: { projects: [{ test: { name: "app", include: ["src/**/*.test.ts"] } }, { test: { name: "node", include: ["scripts/**/*.test.ts"], environment: "node" } }] } };\n',
      );
      write(
        "scripts/lib/x.ts",
        "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n",
      );
      expect(run("scripts/lib/x.ts", "--dry-print").status).toBe(0);
      write(
        "print-related.ts",
        'import config from "./reports/mutation-task/vitest.related.config";\nconsole.log(JSON.stringify(config.test));\n',
      );
      const loaded = spawnSync(tsx, ["print-related.ts"], {
        cwd: dir,
        encoding: "utf8",
      });
      const test = JSON.parse(loaded.stdout);
      expect(test.include).toBeUndefined();
      expect(test.projects).toEqual([
        {
          test: {
            name: "node",
            include: ["scripts/lib/__tests__/x.test.ts"],
            environment: "node",
          },
        },
      ]);
    },
    TIMEOUT,
  );

  it(
    "keeps one project with an empty include when every related test is excluded",
    () => {
      write(
        "vitest.config.ts",
        'export default { test: { projects: [{ test: { name: "app", include: ["scripts/**/*.test.ts"] } }, { test: { name: "node", include: ["other/**/*.test.ts"] } }] } };\n',
      );
      fs.renameSync(
        path.join(dir, "scripts/lib/__tests__/x.test.ts"),
        path.join(dir, "scripts/lib/__tests__/uses-x.test.ts"),
      );
      write(
        "scripts/lib/x.ts",
        "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n",
      );
      expect(
        run("scripts/lib/x.ts", "--dry-print", "--exclude-tests", "**/*")
          .status,
      ).toBe(0);
      write(
        "print-related.ts",
        'import config from "./reports/mutation-task/vitest.related.config";\nconsole.log(JSON.stringify(config.test));\n',
      );
      const loaded = spawnSync(tsx, ["print-related.ts"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(JSON.parse(loaded.stdout).projects).toEqual([
        { test: { name: "app", include: [] } },
      ]);
    },
    TIMEOUT,
  );

  it(
    "keeps component tests out of the node project and node tests out of the jsdom project",
    () => {
      write(
        "vitest.config.ts",
        'export default { test: { projects: [{ test: { name: "ui", environment: "jsdom", include: ["scripts/**/*.test.tsx"] } }, { test: { name: "node", environment: "node", include: ["scripts/**/*.test.ts"] } }] } };\n',
      );
      write(
        "scripts/lib/__tests__/x.component.test.tsx",
        'import { expect, it } from "vitest";\nimport { a } from "../x";\nit("c", () => expect(a).toBe(1));\n',
      );
      write(
        "scripts/lib/x.ts",
        "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n",
      );
      expect(run("scripts/lib/x.ts", "--dry-print").status).toBe(0);
      write(
        "print-related.ts",
        'import config from "./reports/mutation-task/vitest.related.config";\nconsole.log(JSON.stringify(config.test));\n',
      );
      const loaded = spawnSync(tsx, ["print-related.ts"], {
        cwd: dir,
        encoding: "utf8",
      });
      const test = JSON.parse(loaded.stdout);
      expect(test.include).toBeUndefined();
      expect(test.projects).toEqual([
        {
          test: {
            name: "ui",
            environment: "jsdom",
            include: ["scripts/lib/__tests__/x.component.test.tsx"],
          },
        },
        {
          test: {
            name: "node",
            environment: "node",
            include: ["scripts/lib/__tests__/x.test.ts"],
          },
        },
      ]);
    },
    TIMEOUT,
  );

  it(
    "mutates the whole file with --all-lines and keeps the typescript checker with --checkers typescript",
    () => {
      write(
        "scripts/lib/x.ts",
        "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n",
      );
      const result = run(
        "scripts/lib/x.ts",
        "--dry-print",
        "--all-lines",
        "--checkers",
        "typescript",
      );
      const config = JSON.parse(result.stdout);
      expect(config.mutate).toEqual(["scripts/lib/x.ts"]);
      expect(config.checkers).toEqual(["typescript"]);
    },
    TIMEOUT,
  );

  it(
    "mutates an unchanged file as a whole",
    () => {
      const result = run("scripts/lib/x.ts", "--dry-print");
      expect(JSON.parse(result.stdout).mutate).toEqual(["scripts/lib/x.ts"]);
    },
    TIMEOUT,
  );

  it(
    "reports nothing to mutate and exits 0 when the file only lost lines",
    () => {
      write("scripts/lib/x.ts", "export const a = 1;\nexport const b = 2;\n");
      const result = run("scripts/lib/x.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).toContain(
        "scripts/lib/x.ts: no added or changed lines; nothing to mutate",
      );
    },
    TIMEOUT,
  );

  it(
    "does not modify the base config file",
    () => {
      const before = fs.readFileSync(
        path.join(dir, "stryker.config.json"),
        "utf8",
      );
      expect(run("scripts/lib/x.ts", "--dry-print").status).toBe(0);
      expect(
        fs.readFileSync(path.join(dir, "stryker.config.json"), "utf8"),
      ).toBe(before);
    },
    TIMEOUT,
  );
});
