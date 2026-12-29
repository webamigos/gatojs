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

const survivingReport = {
  files: {
    "scripts/lib/x.ts": {
      source: "const a = 1;\nreturn a > 0;",
      mutants: [
        {
          id: "1",
          mutatorName: "ConditionalExpression",
          replacement: "true",
          status: "Survived",
          location: {
            start: { line: 2, column: 8 },
            end: { line: 2, column: 13 },
          },
        },
      ],
    },
  },
};

function writeReport(file: string, value: unknown) {
  write(file, JSON.stringify(value));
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

  describe("with a file under a Next.js dynamic segment", () => {
    const LOCALE_PAGE = "src/app/[locale]/page.tsx";

    beforeEach(() => {
      write(
        LOCALE_PAGE,
        "export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\n",
      );
      write(
        "src/app/[locale]/__tests__/page.test.ts",
        'import { expect, it } from "vitest";\nimport { a } from "../page";\nit("a", () => expect(a).toBe(1));\n',
      );
      git("add", "-A");
      git("commit", "-q", "-m", "locale page");
      git("update-ref", "refs/remotes/origin/main", "HEAD");
    });

    it(
      "prints the changed range with the brackets escaped as character classes",
      () => {
        write(
          LOCALE_PAGE,
          "export const a = 1;\nexport const b = 22;\nexport const c = 33;\nexport const d = 4;\n",
        );
        const result = run(LOCALE_PAGE, "--dry-print");
        expect(result.status).toBe(0);
        expect(JSON.parse(result.stdout).mutate).toEqual([
          "src/app/[[]locale[]]/page.tsx:2-3",
        ]);
      },
      TIMEOUT,
    );

    it(
      "prints an unchanged file as an escaped whole-file spec",
      () => {
        const result = run(LOCALE_PAGE, "--dry-print");
        expect(result.status).toBe(0);
        expect(JSON.parse(result.stdout).mutate).toEqual([
          "src/app/[[]locale[]]/page.tsx",
        ]);
      },
      TIMEOUT,
    );

    it(
      "prints an escaped whole-file spec with --all-lines",
      () => {
        write(
          LOCALE_PAGE,
          "export const a = 1;\nexport const b = 22;\nexport const c = 33;\nexport const d = 4;\n",
        );
        const result = run(LOCALE_PAGE, "--dry-print", "--all-lines");
        expect(result.status).toBe(0);
        expect(JSON.parse(result.stdout).mutate).toEqual([
          "src/app/[[]locale[]]/page.tsx",
        ]);
      },
      TIMEOUT,
    );

    it(
      "keeps the related test of the bracketed file",
      () => {
        expect(run(LOCALE_PAGE, "--dry-print").status).toBe(0);
        const generated = fs.readFileSync(
          path.join(dir, "reports/mutation-task/vitest.related.config.ts"),
          "utf8",
        );
        expect(generated).toContain("src/app/[locale]/__tests__/page.test.ts");
      },
      TIMEOUT,
    );
  });

  it(
    "mutates an unchanged file as a whole",
    () => {
      const result = run("scripts/lib/x.ts", "--dry-print");
      expect(JSON.parse(result.stdout).mutate).toEqual(["scripts/lib/x.ts"]);
    },
    TIMEOUT,
  );

  describe("without a common commit with origin/main", () => {
    const NO_COMMON_COMMIT =
      "No common commit with origin/main. Run git fetch origin main, or pass --base <commit>.\n";

    it(
      "says how to get one when origin/main was never fetched",
      () => {
        git("update-ref", "-d", "refs/remotes/origin/main");

        const result = run("scripts/lib/x.ts");

        expect(result.status).toBe(1);
        expect(result.stderr).toBe(NO_COMMON_COMMIT);
        expect(result.stderr).not.toContain("fatal:");
      },
      TIMEOUT,
    );

    it(
      "says the same when origin/main has an unrelated history",
      () => {
        git("checkout", "-q", "--orphan", "unrelated");
        git("commit", "-q", "-m", "unrelated");
        git("update-ref", "refs/remotes/origin/main", "HEAD");
        git("checkout", "-q", "main");

        const result = run("scripts/lib/x.ts");

        expect(result.status).toBe(1);
        expect(result.stderr).toBe(NO_COMMON_COMMIT);
      },
      TIMEOUT,
    );

    it(
      "does not need origin/main when --base is given",
      () => {
        git("update-ref", "-d", "refs/remotes/origin/main");

        const result = run("scripts/lib/x.ts", "--base", "HEAD", "--dry-print");

        expect(result.status).toBe(0);
        expect(result.stderr).not.toContain("No common commit");
      },
      TIMEOUT,
    );

    it(
      "keeps the error of git for an unknown --base",
      () => {
        const result = run("scripts/lib/x.ts", "--base", "nope", "--dry-print");

        expect(result.status).toBe(1);
        expect(result.stderr).toContain("fatal:");
        expect(result.stderr).toContain("nope");
        expect(result.stderr).not.toContain("No common commit");
      },
      TIMEOUT,
    );
  });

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

  it(
    "mentions --no-gate in the usage",
    () => {
      const result = run("--dry-print");
      expect(result.stderr + result.stdout).toContain("--no-gate");
    },
    TIMEOUT,
  );

  it(
    "keeps a stale split report and runs no gate with --dry-print",
    () => {
      writeReport("reports/mutation-task/7/mutation.json", survivingReport);
      const result = run("scripts/lib/x.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(
        fs.existsSync(path.join(dir, "reports/mutation-task/7/mutation.json")),
      ).toBe(true);
      expect(result.stdout + result.stderr).not.toContain("Mutation gate");
    },
    TIMEOUT,
  );

  describe("with a fake Stryker", () => {
    beforeEach(() => {
      write("gato/gato.json", "{}");
      write(
        "mutation-gate.json",
        JSON.stringify({ critical: ["scripts/lib/x.ts"], allowed: [] }),
      );
      write("scripts/lib/y.ts", "export const d = 4;\nexport const e = 5;\n");
      write(
        "scripts/lib/__tests__/y.test.ts",
        'import { expect, it } from "vitest";\nimport { d } from "../y";\nit("d", () => expect(d).toBe(4));\n',
      );
      git("add", "-A");
      git("commit", "-q", "-m", "more");
      git("update-ref", "refs/remotes/origin/main", "HEAD");
      write(
        "fake-bin/fake-stryker.mjs",
        [
          'import fs from "node:fs";',
          'import path from "node:path";',
          "const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));",
          "const status = process.env.FAKE_MUTANT_STATUS;",
          "const report = { files: { 'scripts/lib/x.ts': { source: 'const a = 1;\\nreturn a > 0;', mutants: [{ id: '1', mutatorName: 'ConditionalExpression', replacement: 'true', status, location: { start: { line: 2, column: 8 }, end: { line: 2, column: 13 } } }] } } };",
          "fs.mkdirSync(path.dirname(config.jsonReporter.fileName), { recursive: true });",
          "fs.writeFileSync(config.jsonReporter.fileName, JSON.stringify(report));",
          "process.exit(Number(process.env.FAKE_STRYKER_EXIT ?? 0));",
          "",
        ].join("\n"),
      );
      write(
        "fake-bin/npx",
        [
          "#!/bin/sh",
          'if [ "$1" = "stryker" ]; then',
          "  shift; shift",
          '  exec node "$FAKE_STRYKER" "$1"',
          "fi",
          'PATH="$ORIGINAL_PATH" exec npx "$@"',
          "",
        ].join("\n"),
      );
      fs.chmodSync(path.join(dir, "fake-bin/npx"), 0o755);
    });

    function runFake(
      mutantStatus: string,
      args: string[],
      extraEnv: Record<string, string> = {},
    ) {
      return spawnSync(tsx, [script, ...args], {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          ORIGINAL_PATH: process.env.PATH ?? "",
          PATH: `${path.join(dir, "fake-bin")}:${process.env.PATH ?? ""}`,
          FAKE_STRYKER: path.join(dir, "fake-bin/fake-stryker.mjs"),
          FAKE_MUTANT_STATUS: mutantStatus,
          ...extraEnv,
        },
      });
    }

    it(
      "runs the gate on the report it wrote and prints the OK line",
      () => {
        const result = runFake("Killed", ["scripts/lib/x.ts"]);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(
          "Mutation gate: OK (reports: reports/mutation-task/mutation.json).",
        );
      },
      TIMEOUT,
    );

    it(
      "exits non-zero and prints the survivor when the gate finds one",
      () => {
        const result = runFake("Survived", ["scripts/lib/x.ts"]);
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(
          "Untested mutant in a critical file: scripts/lib/x.ts",
        );
      },
      TIMEOUT,
    );

    it(
      "exits non-zero when Stryker fails even though the gate passes",
      () => {
        const result = runFake("Killed", ["scripts/lib/x.ts"], {
          FAKE_STRYKER_EXIT: "1",
        });
        expect(result.status).not.toBe(0);
      },
      TIMEOUT,
    );

    it(
      "skips the gate with --no-gate even when a mutant survived",
      () => {
        const result = runFake("Survived", ["scripts/lib/x.ts", "--no-gate"]);
        expect(result.status).toBe(0);
        expect(result.stdout + result.stderr).not.toContain("Mutation gate");
        expect(result.stdout + result.stderr).not.toContain("Untested mutant");
      },
      TIMEOUT,
    );

    it(
      "removes a stale split report before writing new reports",
      () => {
        writeReport("reports/mutation-task/7/mutation.json", survivingReport);
        const result = runFake("Killed", ["scripts/lib/x.ts"]);
        expect(result.status).toBe(0);
        expect(
          fs.existsSync(
            path.join(dir, "reports/mutation-task/7/mutation.json"),
          ),
        ).toBe(false);
        expect(result.stdout).toContain(
          "Mutation gate: OK (reports: reports/mutation-task/mutation.json).",
        );
      },
      TIMEOUT,
    );

    it(
      "gates only the reports it wrote, not an older full-run report",
      () => {
        writeReport("reports/mutation/mutation.json", survivingReport);
        const result = runFake("Killed", ["scripts/lib/x.ts"]);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(
          "Mutation gate: OK (reports: reports/mutation-task/mutation.json).",
        );
      },
      TIMEOUT,
    );

    it(
      "gates every split report in numeric order",
      () => {
        const result = runFake("Killed", [
          "scripts/lib/x.ts",
          "scripts/lib/y.ts",
          "--split",
          "1",
        ]);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(
          "Mutation gate: OK (reports: reports/mutation-task/0/mutation.json, reports/mutation-task/1/mutation.json).",
        );
      },
      TIMEOUT,
    );
  });
});

describe("mutation-task script run from a package directory", () => {
  const PACKAGE = "packages/pkg";
  const packageDir = () => path.join(dir, PACKAGE);

  function runInPackage(...args: string[]) {
    return spawnSync(tsx, [script, ...args], {
      cwd: packageDir(),
      encoding: "utf8",
    });
  }

  beforeEach(() => {
    write(`${PACKAGE}/package.json`, '{"name":"pkg","type":"module"}');
    write(
      `${PACKAGE}/vitest.config.ts`,
      'export default { test: { include: ["src/**/*.test.ts"] } };\n',
    );
    write(
      `${PACKAGE}/stryker.config.json`,
      JSON.stringify({
        testRunner: "vitest",
        checkers: ["typescript"],
        incremental: true,
        mutate: ["src/**/*.ts"],
        ignorePatterns: ["reports", "node_modules"],
        timeoutMS: 15000,
      }),
    );
    write(
      `${PACKAGE}/src/a.ts`,
      "export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\nexport const e = 5;\n",
    );
    write(
      `${PACKAGE}/src/__tests__/a.test.ts`,
      'import { expect, it } from "vitest";\nimport { a } from "../a";\nit("a", () => expect(a).toBe(1));\n',
    );
    git("add", "-A");
    git("commit", "-q", "-m", "package");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
  });

  it(
    "limits mutate to the package-relative changed range",
    () => {
      write(
        `${PACKAGE}/src/a.ts`,
        "export const a = 1;\nexport const b = 2;\nexport const c = 33;\nexport const d = 44;\nexport const e = 5;\n",
      );
      const result = runInPackage("src/a.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).mutate).toEqual(["src/a.ts:3-4"]);
    },
    TIMEOUT,
  );

  it(
    "reports nothing to mutate when the package file only lost lines",
    () => {
      write(
        `${PACKAGE}/src/a.ts`,
        "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
      );
      const result = runInPackage("src/a.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).toContain(
        "src/a.ts: no added or changed lines; nothing to mutate",
      );
    },
    TIMEOUT,
  );

  it(
    "mutates the whole package file with --all-lines",
    () => {
      write(
        `${PACKAGE}/src/a.ts`,
        "export const a = 1;\nexport const b = 2;\nexport const c = 33;\nexport const d = 44;\nexport const e = 5;\n",
      );
      const result = runInPackage("src/a.ts", "--dry-print", "--all-lines");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).mutate).toEqual(["src/a.ts"]);
    },
    TIMEOUT,
  );

  it(
    "mutates an unchanged package file as a whole, as a root run does",
    () => {
      const result = runInPackage("src/a.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).mutate).toEqual(["src/a.ts"]);
    },
    TIMEOUT,
  );

  it(
    "ignores a change to a root file with the same relative path",
    () => {
      write("src/a.ts", "export const z = 0;\n");
      git("add", "-A");
      git("commit", "-q", "-m", "root file");
      git("update-ref", "refs/remotes/origin/main", "HEAD");
      write("src/a.ts", "export const z = 0;\nexport const y = 1;\n");
      const result = runInPackage("src/a.ts", "--dry-print");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).mutate).toEqual(["src/a.ts"]);
    },
    TIMEOUT,
  );
});

describe("mutation-task script with an integration Stryker config", () => {
  const relatedConfig = () =>
    fs.readFileSync(
      path.join(dir, "reports/mutation-task/vitest.related.config.ts"),
      "utf8",
    );

  beforeEach(() => {
    write(
      "vitest.config.ts",
      'export default { test: { include: ["**/*.test.ts"], exclude: ["**/node_modules/**", "**/*.integration.test.ts"] } };\n',
    );
    write(
      "vitest.integration.config.ts",
      'export default { test: { include: ["**/*.integration.test.ts"] } };\n',
    );
    write(
      "stryker.integration.config.json",
      JSON.stringify({
        testRunner: "vitest",
        vitest: { configFile: "vitest.integration.config.ts" },
        checkers: ["typescript"],
        incremental: true,
        mutate: ["scripts/lib/**/*.ts"],
        ignorePatterns: ["reports", "node_modules"],
        timeoutMS: 15000,
      }),
    );
    write(
      "scripts/lib/__tests__/x.integration.test.ts",
      'import { expect, it } from "vitest";\nimport { b } from "../x";\nit("b", () => expect(b).toBe(2));\n',
    );
    git("add", "-A");
    git("commit", "-q", "-m", "integration config");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
  });

  it(
    "picks the related tests with the Vitest config named in the Stryker config",
    () => {
      const result = run(
        "scripts/lib/x.ts",
        "--dry-print",
        "--config",
        "stryker.integration.config.json",
      );

      expect(result.status).toBe(0);
      expect(relatedConfig()).toContain(
        'import base from "../../vitest.integration.config";',
      );
      expect(relatedConfig()).toContain(
        'const include = ["scripts/lib/__tests__/x.integration.test.ts"];',
      );
    },
    TIMEOUT,
  );

  it(
    "keeps the unit Vitest config when the Stryker config names an empty Vitest config file",
    () => {
      write(
        "stryker.empty-vitest.config.json",
        JSON.stringify({
          testRunner: "vitest",
          vitest: { configFile: "" },
          checkers: ["typescript"],
          incremental: true,
          mutate: ["scripts/lib/**/*.ts"],
          ignorePatterns: ["reports", "node_modules"],
          timeoutMS: 15000,
        }),
      );

      const result = run(
        "scripts/lib/x.ts",
        "--dry-print",
        "--config",
        "stryker.empty-vitest.config.json",
      );

      expect(result.status).toBe(0);
      expect(relatedConfig()).toContain(
        'import base from "../../vitest.config";',
      );
    },
    TIMEOUT,
  );

  it(
    "keeps the unit Vitest config without --config",
    () => {
      const result = run("scripts/lib/x.ts", "--dry-print");

      expect(result.status).toBe(0);
      expect(relatedConfig()).toContain(
        'import base from "../../vitest.config";',
      );
      expect(relatedConfig()).toContain(
        'const include = ["scripts/lib/__tests__/x.test.ts"];',
      );
    },
    TIMEOUT,
  );
});
