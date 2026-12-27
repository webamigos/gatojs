// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { getFileInfo } from "prettier";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  readSourceSnapshot,
  type SourceSnapshot,
} from "../../../packages/gato-cli/src/update/snapshot";

const SLOW = 60_000;
const WARM_UP = 900_000;

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relativePath: string): string =>
  readFileSync(path.join(repoRoot, relativePath), "utf8");

describe("eslint.config.mjs", () => {
  let eslint: ESLint;

  // WHY: the first lintText loads the config, parsers and plugins, which takes minutes on a busy machine.
  beforeAll(async () => {
    eslint = new ESLint({ cwd: repoRoot });
    await eslint.lintText("export {};\n", { filePath: "src/warm-up.ts" });
  }, WARM_UP);

  it.each(["reports", "build", "dist", "out", "coverage"])(
    "reports console.log in a project module named %s",
    async (name) => {
      const results = await eslint.lintText('console.log("total");\n', {
        filePath: `src/features/${name}/services/totals.ts`,
      });

      expect(
        results.flatMap(({ messages }) =>
          messages.map(({ ruleId, line, severity }) => ({
            ruleId,
            line,
            severity,
          })),
        ),
      ).toEqual([{ ruleId: "no-console", line: 1, severity: 2 }]);
    },
    SLOW,
  );

  it.each([
    "src/features/devtools/build/strip-client.ts",
    "src/features/devtools/build/__tests__/strip-client.test.ts",
  ])(
    "lints %s and finds no problem",
    async (file) => {
      const results = await eslint.lintFiles([file]);

      expect(
        results.map(({ filePath, messages }) => ({
          file: path.relative(repoRoot, filePath),
          messages,
        })),
      ).toEqual([{ file, messages: [] }]);
    },
    SLOW,
  );

  it.each([
    "reports/a.js",
    "build/a.js",
    "dist/a.js",
    "out/a.js",
    "coverage/a.js",
    "packages/env/reports/a.js",
    "packages/env/build/a.js",
    "packages/env/dist/a.js",
    "packages/env/out/a.js",
    "packages/env/coverage/a.js",
  ])(
    "still ignores the output file %s",
    async (file) => {
      expect(await eslint.isPathIgnored(file)).toBe(true);
    },
    SLOW,
  );
});

describe(".prettierignore and .gitignore, the two files prettier reads", () => {
  const isIgnored = async (file: string, ignoreFiles: string[]) => {
    const { ignored } = await getFileInfo(path.join(repoRoot, file), {
      ignorePath: ignoreFiles.map((name) => path.join(repoRoot, name)),
    });
    return ignored;
  };

  it.each([
    "src/features/reports/module.ts",
    "src/features/dist/module.ts",
    "src/features/coverage/module.ts",
    "src/features/volumes/module.ts",
    "src/features/build/module.ts",
    "src/features/out/module.ts",
    "src/features/billing/services/reports/totals.ts",
    "src/app/[locale]/(app)/reports/page.tsx",
  ])("prettier formats the source file %s", async (file) => {
    expect(await isIgnored(file, [".gitignore", ".prettierignore"])).toBe(
      false,
    );
  });

  it.each([
    "reports/a.js",
    "dist/a.js",
    "coverage/a.js",
    "volumes/a.json",
    "packages/env/reports/a.js",
    "packages/env/dist/a.js",
    "packages/env/coverage/a.js",
    "apps/web/reports/a.js",
    "apps/web/dist/a.js",
    "apps/web/coverage/a.js",
  ])(".prettierignore alone still skips the output file %s", async (file) => {
    expect(await isIgnored(file, [".prettierignore"])).toBe(true);
  });

  it.each([
    "build/a.js",
    "out/a.js",
    "packages/env/build/a.js",
    "packages/env/out/a.js",
  ])("prettier still skips the output file %s", async (file) => {
    expect(await isIgnored(file, [".gitignore", ".prettierignore"])).toBe(true);
  });
});

describe(".gitignore", () => {
  const IGNORED = 0;
  const NOT_IGNORED = 1;

  let repository = "";

  // WHY: git hooks export GIT_DIR and GIT_INDEX_FILE, which would point git at the outer repository.
  const environment = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    ),
    NODE_ENV: process.env.NODE_ENV,
  };

  const git = (...args: string[]) =>
    spawnSync("git", ["-c", "core.excludesFile=/dev/null", ...args], {
      cwd: repository,
      env: environment,
      encoding: "utf8",
    });

  const checkIgnore = (file: string) =>
    git("check-ignore", "--no-index", "-q", "--", file).status;

  beforeAll(() => {
    repository = realpathSync(
      mkdtempSync(path.join(os.tmpdir(), "ignore-patterns-")),
    );
    expect(git("init", "--quiet", "--template=").status).toBe(0);
    copyFileSync(
      path.join(repoRoot, ".gitignore"),
      path.join(repository, ".gitignore"),
    );
  });

  afterAll(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  it.each([
    "src/features/reports/module.ts",
    "src/features/build/module.ts",
    "src/features/dist/module.ts",
    "src/features/out/module.ts",
    "src/features/coverage/module.ts",
    "src/features/volumes/module.ts",
    "src/features/devtools/build/strip-client.ts",
    "src/features/billing/services/build/totals.ts",
    "src/app/[locale]/(app)/coverage/page.tsx",
  ])("git tracks the source file %s", (file) => {
    expect(checkIgnore(file)).toBe(NOT_IGNORED);
  });

  it.each([
    "reports/a.js",
    "build/a.js",
    "dist/a.js",
    "out/a.js",
    "coverage/a.js",
    "volumes/a.json",
    "packages/env/build/a.js",
    "packages/env/dist/a.js",
    "packages/env/out/a.js",
    "packages/env/coverage/a.js",
    "packages/gato-cli/reports/a.js",
    "apps/web/build/a.js",
    "apps/web/dist/a.js",
    "apps/web/out/a.js",
    "apps/web/coverage/a.js",
  ])("git still ignores the output file %s", (file) => {
    expect(checkIgnore(file)).toBe(IGNORED);
  });
});

type StrykerConfig = {
  mutate: string[];
  ignorePatterns: string[];
  tempDirName: string;
  incrementalFile: string;
  htmlReporter?: { fileName: string };
  jsonReporter?: { fileName: string };
};

type StrykerProjectReader = new (
  fileSystem: {
    readdir: (
      directory: string,
    ) => Promise<{ name: string; isDirectory: () => boolean }[]>;
  },
  log: Record<"debug" | "info" | "warn", () => void> & {
    isDebugEnabled: () => boolean;
  },
  options: Record<string, unknown>,
) => {
  read: () => Promise<{
    files: Map<string, unknown>;
    filesToMutate: Map<string, unknown>;
  }>;
};

describe.each(["stryker.config.json", "stryker.integration.config.json"])(
  "%s",
  (configFile) => {
    let ProjectReader: StrykerProjectReader;

    // WHY: Stryker does not export its file matcher, so this loads the class that builds the sandbox file list.
    beforeAll(async () => {
      const entry = createRequire(import.meta.url).resolve(
        "@stryker-mutator/core",
      );
      const loaded = (await import(
        pathToFileURL(path.join(path.dirname(entry), "fs/project-reader.js"))
          .href
      )) as { ProjectReader: StrykerProjectReader };
      ProjectReader = loaded.ProjectReader;
    }, SLOW);

    const readProjectWithOnly = async (file: string) => {
      const config = JSON.parse(read(configFile)) as StrykerConfig;
      const segments = file.split("/");
      const readdir = async (directory: string) => {
        const relative = path.relative(process.cwd(), directory);
        const depth = relative === "" ? 0 : relative.split(path.sep).length;
        return [
          {
            name: segments[depth] as string,
            isDirectory: () => depth < segments.length - 1,
          },
        ];
      };
      const silent = () => undefined;
      const project = await new ProjectReader(
        { readdir },
        {
          debug: silent,
          info: silent,
          warn: silent,
          isDebugEnabled: () => false,
        },
        {
          htmlReporter: { fileName: "reports/mutation/mutation.html" },
          jsonReporter: { fileName: "reports/mutation/mutation.json" },
          ...config,
          incremental: false,
        },
      ).read();
      const relativeNames = (files: Map<string, unknown>) =>
        [...files.keys()].map((name) => path.relative(process.cwd(), name));
      return {
        copied: relativeNames(project.files),
        mutated: relativeNames(project.filesToMutate),
      };
    };

    it.each([
      "src/features/reports/services/queries/get-totals.ts",
      "src/features/volumes/services/queries/get-totals.ts",
      "src/features/docs/services/queries/get-totals.ts",
      "src/features/billing/services/reports/get-totals.ts",
    ])("copies and mutates %s", async (file) => {
      expect(await readProjectWithOnly(file)).toEqual({
        copied: [file],
        mutated: [file],
      });
    });

    it("copies .gato/state.json, which names the tests of GatoJS", async () => {
      expect(await readProjectWithOnly(".gato/state.json")).toEqual({
        copied: [".gato/state.json"],
        mutated: [],
      });
    });

    it.each([
      ".gato/phase",
      ".gato/backup/state.json",
      "reports/mutation/index.js",
      "volumes/postgres/a.json",
      "docs/adrs/a.md",
      "packages/env/reports/a.js",
      "apps/web/reports/a.js",
    ])("still leaves out %s", async (file) => {
      expect(await readProjectWithOnly(file)).toEqual({
        copied: [],
        mutated: [],
      });
    });
  },
);

describe("a project created from GatoJS", () => {
  let project: SourceSnapshot;

  beforeAll(async () => {
    project = await readSourceSnapshot(repoRoot, ["core"], {
      name: "Acme CRM",
      slug: "acme-crm",
      snake: "acme_crm",
    });
  }, SLOW);

  it.each([
    ".gitignore",
    ".prettierignore",
    "eslint.config.mjs",
    "packages/eslint-config/src/rules.mjs",
    "stryker.config.json",
    "stryker.integration.config.json",
  ])("gets %s unchanged and receives its later updates", (file) => {
    expect(project.files.get(file)?.content.toString("utf8")).toBe(read(file));
    expect(project.config.seedFiles).not.toContain(file);
  });

  it("runs ESLint on the whole project in npm run lint", () => {
    const packageJson: unknown = JSON.parse(
      project.files.get("package.json")?.content.toString("utf8") ?? "{}",
    );

    expect(packageJson).toMatchObject({
      scripts: {
        lint: "eslint --cache --cache-strategy content --cache-location node_modules/.cache/eslint/",
      },
    });
  });
});
