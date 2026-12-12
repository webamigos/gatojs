import { execFile } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { checkGatoFiles } from "../../doctor/files.js";
import { readState } from "../../manifest/state.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

const exec = promisify(execFile);
const DEVTOOLS_FILE = "src/devtools.generated.ts";
const PRETTIER = ".prettierignore";
const ESLINT = "eslint.config.mjs";

const PRETTIER_V1 = "node_modules\nsrc/modules.generated.ts\n";
const PRETTIER_V2 =
  "node_modules\nsrc/devtools.generated.ts\nsrc/modules.generated.ts\n";
const ESLINT_V1 = `import { defineConfig, globalIgnores } from "eslint/config";

const eslintConfig = defineConfig([
  globalIgnores([
    "src/modules.generated.ts",
  ]),
]);

export default eslintConfig;
`;
const ESLINT_V2 = ESLINT_V1.replace(
  '    "src/modules.generated.ts",\n',
  '    "src/modules.generated.ts",\n    "src/devtools.generated.ts",\n',
);

afterEach(async () => {
  await removeTempDirs();
});

async function setKit(
  kitDir: string,
  format: number,
  files: { prettier: string; eslint: string },
  generated: boolean,
): Promise<void> {
  const configPath = join(kitDir, "gato/gato.json");
  const config = JSON.parse(await readFile(configPath, "utf8")) as {
    gatoFormat: number;
    generatedFiles: string[];
  };
  config.gatoFormat = format;
  if (generated) {
    config.generatedFiles.push(DEVTOOLS_FILE);
  }
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
  await writeFile(join(kitDir, PRETTIER), files.prettier);
  await writeFile(join(kitDir, ESLINT), files.eslint);
}

async function listInCore(kitDir: string): Promise<void> {
  const path = join(kitDir, "gato/modules/core.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as {
    files: string[];
  };
  manifest.files.push(PRETTIER, ESLINT);
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function cloneTag(kitDir: string, version: string): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version,
    runner: spawnRunner,
    tmpDir: await makeTempDir("gato-tag-"),
    name: "kit",
  });
}

async function commitAll(dir: string, message: string): Promise<void> {
  await exec("git", ["-C", dir, "add", "-A"]);
  await exec("git", [
    "-C",
    dir,
    "commit",
    "-q",
    "--no-verify",
    "--allow-empty",
    "-m",
    message,
  ]);
}

async function projectOnBase(targetFiles: {
  prettier: string;
  eslint: string;
}): Promise<{ dir: string; kitDir: string }> {
  const kitDir = await makeTaggedKit(
    async (dir) => {
      await setKit(dir, 15, targetFiles, true);
    },
    async (dir) => {
      await listInCore(dir);
      await setKit(
        dir,
        14,
        { prettier: PRETTIER_V1, eslint: ESLINT_V1 },
        false,
      );
    },
  );
  const dir = await createProjectFromTag(kitDir, "app", []);
  return { dir, kitDir };
}

async function runUpdate(dir: string, kitDir: string) {
  return update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner: async () => {},
    log: () => {},
  });
}

async function changedGatoFiles(dir: string) {
  const state = await readState(dir);
  const report = await checkGatoFiles({
    state,
    readProject: async (path) => readFile(join(dir, path)).catch(() => null),
  });
  return { modified: report.modified, deleted: report.deleted };
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("update from format 14 to 15: ignore files owned by Gato", () => {
  it("an unmodified project ends with both files equal to the source and no changed Gato files", async () => {
    const { dir, kitDir } = await projectOnBase({
      prettier: PRETTIER_V2,
      eslint: ESLINT_V2,
    });
    expect(await readFile(join(dir, PRETTIER), "utf8")).toBe(PRETTIER_V1);

    expect(await runUpdate(dir, kitDir)).toEqual({ exitCode: 0 });

    expect(await readFile(join(dir, PRETTIER), "utf8")).toBe(PRETTIER_V2);
    expect(await readFile(join(dir, ESLINT), "utf8")).toBe(ESLINT_V2);
    expect(await changedGatoFiles(dir)).toEqual({ modified: [], deleted: [] });
  });

  it("an unmodified project whose source does not carry the entry keeps both files byte for byte", async () => {
    const { dir, kitDir } = await projectOnBase({
      prettier: PRETTIER_V1,
      eslint: ESLINT_V1,
    });

    await runUpdate(dir, kitDir);

    expect(await readFile(join(dir, PRETTIER), "utf8")).toBe(PRETTIER_V1);
    expect(await readFile(join(dir, ESLINT), "utf8")).toBe(ESLINT_V1);
    expect(await changedGatoFiles(dir)).toEqual({ modified: [], deleted: [] });
  });

  it("a locally modified file that the source did not change gets the entry exactly once and keeps the local line", async () => {
    const { dir, kitDir } = await projectOnBase({
      prettier: PRETTIER_V1,
      eslint: ESLINT_V1,
    });
    await writeFile(join(dir, PRETTIER), `${PRETTIER_V1}my-local-dir\n`);
    await writeFile(
      join(dir, ESLINT),
      ESLINT_V1.replace(
        '"src/modules.generated.ts",',
        '"src/modules.generated.ts",\n    "my-local/**",',
      ),
    );
    await commitAll(dir, "local edits");

    await runUpdate(dir, kitDir);

    const prettier = await readFile(join(dir, PRETTIER), "utf8");
    expect(prettier).toBe(
      `${PRETTIER_V1}my-local-dir\nsrc/devtools.generated.ts\n`,
    );
    const eslint = await readFile(join(dir, ESLINT), "utf8");
    expect(count(eslint, '"src/devtools.generated.ts"')).toBe(1);
    expect(eslint).toContain('"my-local/**"');
  });

  it("an ejected file gets the entry exactly once", async () => {
    const { dir, kitDir } = await projectOnBase({
      prettier: PRETTIER_V1,
      eslint: ESLINT_V1,
    });
    const statePath = join(dir, ".gato/state.json");
    const state = JSON.parse(await readFile(statePath, "utf8")) as {
      ejected: Record<string, unknown>;
    };
    state.ejected = {
      [PRETTIER]: { reason: "custom ignores", ejectedAt: "2026-12-01" },
      [ESLINT]: { reason: "custom lint", ejectedAt: "2026-12-01" },
    };
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
    await commitAll(dir, "eject");

    await runUpdate(dir, kitDir);

    expect(await readFile(join(dir, PRETTIER), "utf8")).toBe(
      `${PRETTIER_V1}src/devtools.generated.ts\n`,
    );
    expect(
      count(
        await readFile(join(dir, ESLINT), "utf8"),
        '"src/devtools.generated.ts"',
      ),
    ).toBe(1);
  });
});

describe("update from format 14 to 15: a recorded ignore file missing from the project", () => {
  const exists = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );

  it.each([PRETTIER, ESLINT])(
    "does not throw and does not create or migrate a missing %s",
    async (missing) => {
      const { dir, kitDir } = await projectOnBase({
        prettier: PRETTIER_V1,
        eslint: ESLINT_V1,
      });
      const state = await readState(dir);
      const recorded = Object.values(state.modules).flatMap((entry) =>
        Object.keys(entry.files),
      );
      expect(recorded).toContain(missing);
      await rm(join(dir, missing));
      await commitAll(dir, "delete ignore file");

      await expect(runUpdate(dir, kitDir)).resolves.toEqual({ exitCode: 0 });

      expect(await exists(join(dir, missing))).toBe(false);
      const other = missing === PRETTIER ? ESLINT : PRETTIER;
      expect(await exists(join(dir, other))).toBe(true);
    },
  );
});
