import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { checkGatoFiles } from "../../doctor/files.js";
import type { GatoFilesReport } from "../../doctor/files.js";
import { generate } from "../../generate/index.js";
import { readState, writeState } from "../../manifest/state.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { undoEject } from "../eject.js";
import { remove } from "../remove.js";
import { update } from "../update.js";

// WHY: every test builds git repos through several subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ALPHA_FILE = "prisma/schema/a.prisma";

const ALPHA = `model Alpha {
  id String @id

  // gato:relations:start
  // gato:relations:end
}
`;
const ALPHA_HASH =
  "17be54a38b32673ca1b88618493b30b37f6c9d151b76cbf30c8fa38dd2cb9d15";

const ALPHA_WITH_BETAS = `model Alpha {
  id String @id

  // gato:relations:start
  betas Beta[]
  // gato:relations:end
}
`;

const NEW_ALPHA = `model Alpha {
  id   String @id
  name String

  // gato:relations:start
  // gato:relations:end
}
`;

const NEW_ALPHA_WITH_BETAS = `model Alpha {
  id   String @id
  name String

  // gato:relations:start
  betas Beta[]
  // gato:relations:end
}
`;

const BETA = `model Beta {
  id      String @id
  alphaId String
  alpha   Alpha  @relation(fields: [alphaId], references: [id])
}
`;

const NO_CHANGES: GatoFilesReport = {
  modified: [],
  deleted: [],
  ejected: [],
  staleEjected: [],
};

let log: ReturnType<typeof vi.fn<(line: string) => void>>;
const runner: Runner = async () => {};

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
});

afterEach(async () => {
  await removeTempDirs();
});

async function put(root: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

async function writeModule(
  kitDir: string,
  manifest: {
    name: string;
    requires: string[];
    schemaRelations: { model: string; field: string }[];
  },
  schema: string,
): Promise<void> {
  const { name } = manifest;
  await put(
    kitDir,
    `gato/modules/${name}.json`,
    `${JSON.stringify({ ...manifest, version: "0.1.0", description: name, files: [`prisma/schema/${name}.prisma`, `src/features/${name}/**`] }, null, 2)}\n`,
  );
  await put(kitDir, `prisma/schema/${name}.prisma`, schema);
  await put(
    kitDir,
    `src/features/${name}/module.ts`,
    `export default { key: "${name}" };\n`,
  );
}

const writeA = (kitDir: string, schema: string) =>
  writeModule(kitDir, { name: "a", requires: [], schemaRelations: [] }, schema);

const writeB = (kitDir: string, field: string | null) =>
  writeModule(
    kitDir,
    {
      name: "b",
      requires: ["a"],
      schemaRelations: field === null ? [] : [{ model: "Alpha", field }],
    },
    BETA,
  );

async function writeBoth(kitDir: string): Promise<void> {
  await writeA(kitDir, ALPHA);
  await writeB(kitDir, "betas Beta[]");
}

async function giveCoreOnlyItsOwnSchemas(kitDir: string): Promise<void> {
  const path = "gato/modules/core.json";
  const manifest = await readFile(join(kitDir, path), "utf8");
  expect(manifest).toContain('"prisma/schema/**"');
  await put(
    kitDir,
    path,
    manifest.replace(
      '"prisma/schema/**"',
      '"prisma/schema/auth.prisma", "prisma/schema/organizations.prisma"',
    ),
  );
}

async function makeProject(
  options: {
    first?: (kitDir: string) => Promise<void>;
    second?: (kitDir: string) => Promise<void>;
  } = {},
): Promise<{ dir: string; kitDir: string }> {
  const kitDir = await makeTaggedKit(
    options.second ?? (async () => {}),
    async (root) => {
      await giveCoreOnlyItsOwnSchemas(root);
      await (options.first ?? writeBoth)(root);
    },
  );
  return { kitDir, dir: await createProjectFromTag(kitDir, "app", ["a", "b"]) };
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

async function runUpdate(project: {
  dir: string;
  kitDir: string;
}): Promise<{ exitCode: number }> {
  return update({
    projectDir: project.dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(project.kitDir, "0.1.0"),
    targetKitDir: await cloneTag(project.kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner,
    log,
  });
}

async function readAlpha(dir: string): Promise<string> {
  return readFile(join(dir, ALPHA_FILE), "utf8");
}

async function recordedAlphaHash(dir: string): Promise<string | undefined> {
  return (await readState(dir)).modules.a?.files[ALPHA_FILE];
}

async function changedGatoFiles(dir: string): Promise<GatoFilesReport> {
  return checkGatoFiles({
    state: await readState(dir),
    readProject: async (path) =>
      readFile(join(dir, path)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
          return null;
        }
        throw error;
      }),
  });
}

const removeOf = (dir: string, module: string) =>
  remove({
    projectDir: dir,
    module,
    force: false,
    install: false,
    runner,
    log,
  });

describe("a project with a relation between two modules", () => {
  it("create writes the line and records the hash of the file with an empty region", async () => {
    const { dir } = await makeProject();

    expect(await readAlpha(dir)).toBe(ALPHA_WITH_BETAS);
    expect(await recordedAlphaHash(dir)).toBe(ALPHA_HASH);
    expect(await changedGatoFiles(dir)).toEqual(NO_CHANGES);
  });

  it("remove of the module with the relation empties the region, then its target can go without --force", async () => {
    const { dir } = await makeProject();
    expect(await readAlpha(dir)).toBe(ALPHA_WITH_BETAS);

    await removeOf(dir, "b");

    expect(await readAlpha(dir)).toBe(ALPHA);
    expect(await recordedAlphaHash(dir)).toBe(ALPHA_HASH);
    expect(await changedGatoFiles(dir)).toEqual(NO_CHANGES);
    expect(await removeOf(dir, "a")).toEqual({ removed: ["a"] });
  });

  it("remove of the target is refused while the other module is installed", async () => {
    const { dir } = await makeProject();
    const before = await snapshotDir(dir, IGNORE);

    await expect(removeOf(dir, "a")).rejects.toThrow(
      "Module a is required by: b",
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });

  it("a hand edit inside the region is no change of a GatoJS file and generate takes it back", async () => {
    const { dir } = await makeProject();
    await put(
      dir,
      ALPHA_FILE,
      ALPHA.replace(
        "  // gato:relations:end",
        "  mine Mine[]\n  // gato:relations:end",
      ),
    );

    expect(await changedGatoFiles(dir)).toEqual(NO_CHANGES);
    expect((await generate(dir)).changed).toEqual(["prisma/schema/a.prisma"]);
    expect(await readAlpha(dir)).toBe(ALPHA_WITH_BETAS);
  });

  it("a hand edit outside of the region is reported, also after generate", async () => {
    const { dir } = await makeProject();
    await put(dir, ALPHA_FILE, `${ALPHA_WITH_BETAS}// mine\n`);

    await generate(dir);

    expect(await changedGatoFiles(dir)).toEqual({
      ...NO_CHANGES,
      modified: ["prisma/schema/a.prisma"],
    });
    expect(await readAlpha(dir)).toBe(`${ALPHA_WITH_BETAS}// mine\n`);
  });

  it("the undo of an eject brings the lines of the other module back", async () => {
    const { dir, kitDir } = await makeProject();
    const state = await readState(dir);
    await writeState(dir, {
      ...state,
      ejected: { [ALPHA_FILE]: { reason: "mine", ejectedAt: "2027-01-01" } },
    });
    await rm(join(dir, ALPHA_FILE));

    await undoEject({
      projectDir: dir,
      file: ALPHA_FILE,
      kitDir: await cloneTag(kitDir, "0.1.0"),
      log,
    });

    expect(await readAlpha(dir)).toBe(ALPHA_WITH_BETAS);
  });
});

describe("gato update of a schema file with a relation region", () => {
  it("writes the new file with the lines of the other module", async () => {
    const project = await makeProject({
      second: (kitDir) => writeA(kitDir, NEW_ALPHA),
    });

    expect(await runUpdate(project)).toEqual({ exitCode: 0 });

    expect(await readAlpha(project.dir)).toBe(NEW_ALPHA_WITH_BETAS);
    expect(log).toHaveBeenCalledWith("  updated        prisma/schema/a.prisma");
    expect(await changedGatoFiles(project.dir)).toEqual(NO_CHANGES);
  });

  it("brings the region and the first relation to it in one version", async () => {
    const project = await makeProject({
      first: async (kitDir) => {
        await writeA(kitDir, "model Alpha {\n  id String @id\n}\n");
        await writeB(kitDir, null);
      },
      second: async (kitDir) => {
        await writeA(kitDir, ALPHA);
        await writeB(kitDir, "betas Beta[]");
      },
    });

    expect(await runUpdate(project)).toEqual({ exitCode: 0 });

    expect(await readAlpha(project.dir)).toBe(ALPHA_WITH_BETAS);
    expect(await changedGatoFiles(project.dir)).toEqual(NO_CHANGES);
  });
});
