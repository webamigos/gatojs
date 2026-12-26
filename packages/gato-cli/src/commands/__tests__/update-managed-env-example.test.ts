import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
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
import { generate } from "../../generate/index.js";
import { readState } from "../../manifest/state.js";
import { spawnRunner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { add } from "../add.js";
import { doctorFilesReport } from "../doctor.js";
import { eject } from "../eject.js";
import { remove } from "../remove.js";
import { update } from "../update.js";

// WHY: every test builds git repos through several subprocesses, which passes the default 5 s on a loaded runner.
vi.setConfig({ testTimeout: 60_000 });

const exec = promisify(execFile);

const ENV_EXAMPLE = ".env.example";
const SELFHOST_EXAMPLE = ".env.selfhost.example";
const PROXY = "src/proxy.ts";
const STATE = ".gato/state.json";

const BASE_ENV = `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gato_project
MULTI_ORG=false
# Where the first admin gets the mail.
ADMIN_EMAIL=
LOG_LEVEL=info

# gato:modules:start
# gato:modules:end
`;

const BASE_SELFHOST = `APP_URL=https://app.example.com
MULTI_ORG=false
LOG_LEVEL=info

# gato:modules:start
# gato:modules:end
`;

const BELONGS_TO_PROJECT =
  ".env.example belongs to the project now: removed it from ejected in .gato/state.json";
const SELFHOST_BELONGS_TO_PROJECT =
  ".env.selfhost.example belongs to the project now: removed it from ejected in .gato/state.json";

let lines: string[];
const log = (line: string) => {
  lines.push(line);
};

beforeEach(() => {
  lines = [];
});

afterEach(async () => {
  await removeTempDirs();
});

function read(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function replaceIn(
  dir: string,
  path: string,
  from: string,
  to: string,
): Promise<void> {
  const content = await read(dir, path);
  if (!content.includes(from)) {
    throw new Error(`${path} has no ${from}`);
  }
  await writeFile(join(dir, path), content.replace(from, to));
}

async function editJson(
  dir: string,
  path: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const json = JSON.parse(await read(dir, path)) as Record<string, unknown>;
  edit(json);
  await writeFile(join(dir, path), `${JSON.stringify(json, null, 2)}\n`);
}

const firstVersion = async (kitDir: string) => {
  await put(kitDir, ENV_EXAMPLE, BASE_ENV);
  await put(kitDir, SELFHOST_EXAMPLE, BASE_SELFHOST);
  await put(kitDir, PROXY, "export const proxy = 1;\n");
  await editJson(kitDir, "gato/modules/core.json", (json) => {
    (json.files as string[]).push(SELFHOST_EXAMPLE, PROXY);
  });
};

const manageEnvExamples = (kitDir: string) =>
  editJson(kitDir, "gato/gato.json", (json) => {
    json.managedFiles = [
      "package.json",
      "package-lock.json",
      ENV_EXAMPLE,
      SELFHOST_EXAMPLE,
    ];
  });

const managedFromTheStart = async (kitDir: string) => {
  await firstVersion(kitDir);
  await manageEnvExamples(kitDir);
};

const useManyOrganizations = (dir: string) =>
  replaceIn(dir, ENV_EXAMPLE, "MULTI_ORG=false", "MULTI_ORG=true");

const ejectFiles =
  (...paths: string[]) =>
  (dir: string) =>
    editJson(dir, STATE, (json) => {
      json.ejected = Object.fromEntries(
        paths.map((path) => [
          path,
          { reason: "our defaults", ejectedAt: "2026-12-20" },
        ]),
      );
    });

type Setup = { dir: string; kitDir: string; base: string; target: string };

async function prepare(input: {
  target?: (kitDir: string) => Promise<void>;
  base?: (kitDir: string) => Promise<void>;
  modules?: string[];
  project?: (dir: string) => Promise<void>;
}): Promise<Setup> {
  const kitDir = await makeTaggedKit(
    input.target ?? manageEnvExamples,
    input.base ?? firstVersion,
  );
  const dir = await createProjectFromTag(kitDir, "app", input.modules ?? []);
  if (input.project) {
    await input.project(dir);
    await exec("git", ["-C", dir, "add", "-A"]);
    await exec("git", ["-C", dir, "commit", "-q", "--no-verify", "-m", "own"]);
  }
  const clone = async (version: string) =>
    cloneSourceVersion({
      source: kitDir,
      version,
      runner: spawnRunner,
      tmpDir: await makeTempDir("gato-tag-"),
      name: "kit",
    });
  return {
    dir,
    kitDir,
    base: await clone("0.1.0"),
    target: await clone("0.2.0"),
  };
}

function run(setup: Setup, dryRun = false) {
  return update({
    projectDir: setup.dir,
    version: "0.2.0",
    baseKitDir: setup.base,
    targetKitDir: setup.target,
    dryRun,
    install: false,
    runner: async () => {},
    log,
  });
}

async function recorded(dir: string, path: string): Promise<unknown> {
  return (await readState(dir)).modules.core?.files[path];
}

async function ejectedOf(dir: string): Promise<unknown> {
  return (JSON.parse(await read(dir, STATE)) as { ejected: unknown }).ejected;
}

async function filesReport(dir: string) {
  return doctorFilesReport(
    await checkGatoFiles({
      state: await readState(dir),
      readProject: (path) => readFile(join(dir, path)),
    }),
    { mode: "block", cli: "npx gato" },
  );
}

describe("update: an env example that the project owns", () => {
  it("keeps the value and the comment of the project, adds the new variable once and writes the region of the target modules", async () => {
    const setup = await prepare({
      modules: ["demo"],
      target: async (kitDir) => {
        await manageEnvExamples(kitDir);
        await replaceIn(
          kitDir,
          ENV_EXAMPLE,
          "LOG_LEVEL=info\n",
          "LOG_LEVEL=info\nNEW_LIMIT=5\n",
        );
        await editJson(kitDir, "gato/modules/demo.json", (json) => {
          json.env = [{ name: "DEMO_EXTRA", example: "extra" }];
        });
      },
      project: (dir) =>
        replaceIn(
          dir,
          ENV_EXAMPLE,
          "MULTI_ORG=false",
          "# One organization per customer.\nMULTI_ORG=true",
        ),
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await read(setup.dir, ENV_EXAMPLE)).toBe(
      `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app
# One organization per customer.
MULTI_ORG=true
# Where the first admin gets the mail.
ADMIN_EMAIL=
LOG_LEVEL=info
NEW_LIMIT=5

# gato:modules:start
# demo
DEMO_EXTRA=extra
# gato:modules:end
`,
    );
    expect(lines).toContain("  merged         .env.example");
    expect(await recorded(setup.dir, ENV_EXAMPLE)).toBe("managed");
    expect(await filesReport(setup.dir)).toEqual({
      exitCode: 0,
      lines: ["GatoJS files: no changes"],
    });
  });

  it("takes the file of the target when the state has a hash and the project did not change it", async () => {
    const setup = await prepare({
      target: async (kitDir) => {
        await manageEnvExamples(kitDir);
        await replaceIn(
          kitDir,
          ENV_EXAMPLE,
          "LOG_LEVEL=info\n",
          "LOG_LEVEL=info\nNEW_LIMIT=5\n",
        );
      },
    });
    expect(await recorded(setup.dir, ENV_EXAMPLE)).toMatch(/^[0-9a-f]{64}$/);

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await read(setup.dir, ENV_EXAMPLE)).toBe(
      `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app
MULTI_ORG=false
# Where the first admin gets the mail.
ADMIN_EMAIL=
LOG_LEVEL=info
NEW_LIMIT=5

# gato:modules:start
# gato:modules:end
`,
    );
    expect(await recorded(setup.dir, ENV_EXAMPLE)).toBe("managed");
    expect(await recorded(setup.dir, SELFHOST_EXAMPLE)).toBe("managed");
  });

  it("reports a conflict when both sides changed the same line", async () => {
    const setup = await prepare({
      target: async (kitDir) => {
        await manageEnvExamples(kitDir);
        await replaceIn(
          kitDir,
          ENV_EXAMPLE,
          "MULTI_ORG=false",
          "MULTI_ORG=maybe",
        );
      },
      project: useManyOrganizations,
    });

    expect(await run(setup)).toEqual({ exitCode: 1 });

    expect(lines).toContain("  conflict       .env.example");
    const merged = await read(setup.dir, ENV_EXAMPLE);
    expect(merged).toContain("<<<<<<< project\nMULTI_ORG=true\n");
    expect(merged).toContain("=======\nMULTI_ORG=maybe\n>>>>>>> v0.2.0\n");
  });
});

describe("update: ejected entries of files that became managed", () => {
  it("removes .env.example, keeps src/proxy.ts, says so once, and doctor finds nothing stale", async () => {
    const setup = await prepare({
      project: async (dir) => {
        await useManyOrganizations(dir);
        await ejectFiles(ENV_EXAMPLE, PROXY)(dir);
      },
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await ejectedOf(setup.dir)).toEqual({
      "src/proxy.ts": { reason: "our defaults", ejectedAt: "2026-12-20" },
    });
    expect(lines.filter((line) => line.includes("belongs to"))).toEqual([
      BELONGS_TO_PROJECT,
    ]);
    expect(await read(setup.dir, ENV_EXAMPLE)).toContain("MULTI_ORG=true\n");
    expect(await filesReport(setup.dir)).toEqual({
      exitCode: 0,
      lines: [
        "GatoJS files:",
        "  ejected   src/proxy.ts (unchanged): our defaults",
      ],
    });
  });

  it("removes both env examples with one line each", async () => {
    const setup = await prepare({
      project: ejectFiles(ENV_EXAMPLE, SELFHOST_EXAMPLE),
    });

    await run(setup);

    expect(await ejectedOf(setup.dir)).toEqual({});
    expect(lines.filter((line) => line.includes("belongs to"))).toEqual([
      BELONGS_TO_PROJECT,
      SELFHOST_BELONGS_TO_PROJECT,
    ]);
  });

  it("removes the entry also when the update ends in a conflict, because the state is already on the new version", async () => {
    const setup = await prepare({
      target: async (kitDir) => {
        await manageEnvExamples(kitDir);
        await replaceIn(
          kitDir,
          ENV_EXAMPLE,
          "MULTI_ORG=false",
          "MULTI_ORG=maybe",
        );
      },
      project: async (dir) => {
        await useManyOrganizations(dir);
        await ejectFiles(ENV_EXAMPLE, PROXY)(dir);
      },
    });

    expect(await run(setup)).toEqual({ exitCode: 1 });

    expect(await ejectedOf(setup.dir)).toEqual({
      "src/proxy.ts": { reason: "our defaults", ejectedAt: "2026-12-20" },
    });
    expect(lines).toContain(BELONGS_TO_PROJECT);
  });

  it("keeps the entry and says nothing when the target does not manage the file", async () => {
    const setup = await prepare({
      target: async () => {},
      project: ejectFiles(ENV_EXAMPLE),
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await ejectedOf(setup.dir)).toEqual({
      ".env.example": { reason: "our defaults", ejectedAt: "2026-12-20" },
    });
    expect(lines.join("\n")).not.toContain("belongs to the project now");
  });

  it("says nothing when the project ejected no managed file", async () => {
    const setup = await prepare({ project: ejectFiles(PROXY) });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await ejectedOf(setup.dir)).toEqual({
      "src/proxy.ts": { reason: "our defaults", ejectedAt: "2026-12-20" },
    });
    expect(lines.join("\n")).not.toContain("belongs to the project now");
  });

  it("changes no byte in a dry run", async () => {
    const setup = await prepare({
      project: async (dir) => {
        await useManyOrganizations(dir);
        await ejectFiles(ENV_EXAMPLE, PROXY)(dir);
      },
    });
    const before = await snapshotDir(setup.dir, IGNORE);

    expect(await run(setup, true)).toEqual({ exitCode: 0 });

    const after = await snapshotDir(setup.dir, IGNORE);
    expect(after[STATE]).toBe(before[STATE]);
    expect(after).toEqual(before);
  });
});

describe("other commands on a managed env example", () => {
  it("doctor --files ignores the change and eject refuses without writing the state", async () => {
    const { dir } = await prepare({
      base: managedFromTheStart,
      project: useManyOrganizations,
    });
    const before = await read(dir, STATE);

    expect(await filesReport(dir)).toEqual({
      exitCode: 0,
      lines: ["GatoJS files: no changes"],
    });
    await expect(
      eject({
        projectDir: dir,
        file: ENV_EXAMPLE,
        reason: "x",
        now: () => new Date("2026-12-26T10:00:00.000Z"),
        log,
      }),
    ).rejects.toThrow(
      ".env.example is managed by GatoJS (npx gato update merges it); it needs no eject",
    );
    expect(await read(dir, STATE)).toBe(before);
  });

  it("generate, add and remove change only the module region", async () => {
    const setup = await prepare({
      base: managedFromTheStart,
      project: useManyOrganizations,
    });
    const { dir } = setup;
    const withoutModules = `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app
MULTI_ORG=true
# Where the first admin gets the mail.
ADMIN_EMAIL=
LOG_LEVEL=info

# gato:modules:start
# gato:modules:end
`;

    await generate(dir);
    expect(await read(dir, ENV_EXAMPLE)).toBe(withoutModules);

    await add({
      projectDir: dir,
      kitDir: setup.base,
      modules: ["demo"],
      install: false,
      runner: async () => {},
      log,
    });
    expect(await read(dir, ENV_EXAMPLE)).toBe(
      `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app
MULTI_ORG=true
# Where the first admin gets the mail.
ADMIN_EMAIL=
LOG_LEVEL=info

# gato:modules:start
# demo
DEMO_TOKEN=app_demo_
DEMO_SECRET=demo-secret-example
# gato:modules:end
`,
    );
    expect(await recorded(dir, ENV_EXAMPLE)).toBe("managed");

    await remove({
      projectDir: dir,
      module: "demo",
      force: false,
      install: false,
      runner: async () => {},
      log,
    });
    expect(await read(dir, ENV_EXAMPLE)).toBe(withoutModules);
  });
});
