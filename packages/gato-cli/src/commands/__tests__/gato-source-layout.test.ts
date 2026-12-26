import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeKitRepo,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion, resolveSource } from "../../source/fetch.js";
import type { GatoState } from "../../manifest/schema.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { readSourceSnapshot } from "../../update/snapshot.js";
import { add } from "../add.js";
import { create } from "../create.js";
import type { CreateOptions } from "../create.js";
import { updateFromSource } from "../update.js";

// WHY: these tests build git repos and projects through several subprocesses; on a loaded runner that passes
// the default 5 s, so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 30_000 });

const git = promisify(execFile);

let source: string;
let tmp: string;
let runner: ReturnType<typeof vi.fn<Runner>>;

beforeEach(async () => {
  source = await makeKitRepo("gato-source");
  tmp = await makeTempDir("gato-layout-");
  runner = vi.fn<Runner>(async () => {});
});

afterEach(async () => {
  await removeTempDirs();
});

function opts(overrides: Partial<CreateOptions> = {}): CreateOptions {
  return {
    target: join(tmp, "acme-shop"),
    kitDir: source,
    modules: [],
    locales: null,
    defaultLocale: null,
    title: null,
    adminEmail: null,
    yes: true,
    setup: false,
    install: false,
    git: false,
    cliSource: null,
    cliDependency: null,
    runner,
    prompter: {
      ask: async (_question, fallback) => fallback,
      confirm: async (_question, fallback) => fallback,
      select: async () => [],
    },
    log: () => {},
    ...overrides,
  };
}

async function editJson(
  dir: string,
  path: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const json = JSON.parse(await readFile(join(dir, path), "utf8")) as Record<
    string,
    unknown
  >;
  edit(json);
  await writeFile(join(dir, path), `${JSON.stringify(json, null, 2)}\n`);
}

async function staleStubVersion(dir: string): Promise<void> {
  await editJson(dir, "kit/kit.json", (json) => {
    json.version = "0.0.1";
  });
}

async function messageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a rejection");
}

function stateAt(version: string): GatoState {
  return {
    kitVersion: version,
    kitRepo: "https://github.com/webamigos/gatojs.git",
    kitFormat: 13,
    project: { name: "Gato Project", slug: "gato-project" },
    locales: ["pl", "en"],
    defaultLocale: "pl",
    modules: {},
    projectModules: {},
    ejected: {},
  };
}

describe("create from a gato/ checkout", () => {
  it("assembles core and audit-logs from gato/modules", async () => {
    const dir = join(tmp, "acme-shop");
    const result = await create(opts({ modules: ["audit-logs"] }));
    expect(result).toEqual({
      projectDir: dir,
      modules: ["core", "audit-logs"],
    });
    expect(
      await readFile(join(dir, "src/features/audit-logs/module.ts"), "utf8"),
    ).toBe('export default { key: "audit-logs" };\n');
    expect(
      await readFile(join(dir, "src/shared/config/project.ts"), "utf8"),
    ).toContain('"Acme Shop"');
  });

  it("copies no kit/, gato/ or .wa/bin/wa.mjs file into the project", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ modules: ["audit-logs"] }));
    expect(existsSync(join(dir, "kit"))).toBe(false);
    expect(existsSync(join(dir, "gato"))).toBe(false);
    expect(existsSync(join(dir, ".wa/bin/wa.mjs"))).toBe(false);
    expect(existsSync(join(dir, "docs"))).toBe(false);
  });

  it("accepts a checkout with gato/gato.json and no kit/ directory", async () => {
    await rm(join(source, "kit"), { recursive: true });
    const dir = join(tmp, "acme-shop");
    await create(opts({ modules: ["audit-logs"] }));
    expect(existsSync(join(dir, "src/features/audit-logs/module.ts"))).toBe(
      true,
    );
  });

  it("takes the version from gato/gato.json, not from a stub kit/kit.json with another version", async () => {
    await staleStubVersion(source);
    await create(opts({ install: true, git: true }));
    const commands = runner.mock.calls.map(([command, args]) =>
      [command, ...args].join(" "),
    );
    expect(commands).toContain(
      "git commit -q --no-verify -m chore: initial commit from GatoJS v2.0.0",
    );
  });

  it("refuses a checkout with only the stub kit/kit.json and creates no directory", async () => {
    await rm(join(source, "gato"), { recursive: true });
    await expect(messageOf(create(opts()))).resolves.toBe(
      `kit/kit.json in ${source} is a compatibility stub (format 13); this checkout has no gato/gato.json`,
    );
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
  });

  it("refuses a directory with neither gato/gato.json nor kit/kit.json and creates no directory", async () => {
    const empty = await makeTempDir("gato-layout-empty-");
    await expect(messageOf(create(opts({ kitDir: empty })))).resolves.toBe(
      `${empty} is not a GatoJS checkout (no gato/gato.json)`,
    );
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it("refuses gatoFormat 28 with the update gato-cli message and creates no directory", async () => {
    await editJson(source, "gato/gato.json", (json) => {
      json.gatoFormat = 28;
    });
    await expect(messageOf(create(opts()))).resolves.toBe(
      "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
  });
});

describe("add from a gato/ checkout", () => {
  it("adds audit-logs with the files of its real manifest", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts());
    expect(existsSync(join(dir, "src/features/audit-logs/module.ts"))).toBe(
      false,
    );
    const result = await add({
      projectDir: dir,
      modules: ["audit-logs"],
      kitDir: source,
      install: false,
      runner,
      log: () => {},
    });
    expect(result).toEqual({ added: ["audit-logs"] });
    expect(
      await readFile(join(dir, "src/features/audit-logs/module.ts"), "utf8"),
    ).toBe('export default { key: "audit-logs" };\n');
  });
});

describe("readSourceSnapshot of a gato/ checkout", () => {
  it("reads the version and module files from gato/, never the stubs", async () => {
    await staleStubVersion(source);
    const snapshot = await readSourceSnapshot(source, ["core", "audit-logs"], {
      name: "Acme Shop",
      slug: "acme-shop",
      snake: "acme_shop",
    });
    expect(snapshot.version).toBe("2.0.0");
    expect(snapshot.manifests.map((manifest) => manifest.name)).toEqual([
      "core",
      "audit-logs",
    ]);
    expect(snapshot.files.has("src/features/audit-logs/module.ts")).toBe(true);
    expect(snapshot.files.has("kit/kit.json")).toBe(false);
    expect(snapshot.files.has("kit/modules/core.json")).toBe(false);
    expect(snapshot.files.has("gato/gato.json")).toBe(false);
    expect(snapshot.files.has(".wa/bin/wa.mjs")).toBe(false);
  });
});

describe("readSourceSnapshot of modules without package.json", () => {
  it("resolves without a package.json entry when no selected module owns package.json", async () => {
    const snapshot = await readSourceSnapshot(source, ["audit-logs"], {
      name: "Acme Shop",
      slug: "acme-shop",
      snake: "acme_shop",
    });
    expect(snapshot.files.has("package.json")).toBe(false);
    expect([...snapshot.files.keys()]).toEqual([
      "src/features/audit-logs/module.ts",
    ]);
  });
});

describe("resolveSource with a local gato/ checkout", () => {
  it("checks the project version against gato/gato.json, not the stub", async () => {
    await staleStubVersion(source);
    await expect(
      resolveSource({
        kitFlag: source,
        envSource: undefined,
        state: stateAt("2.0.0"),
        runner,
        tmpDir: tmp,
      }),
    ).resolves.toBe(source);
  });

  it("names the gato/gato.json version when it differs from the project", async () => {
    await expect(
      messageOf(
        resolveSource({
          kitFlag: source,
          envSource: undefined,
          state: stateAt("1.9.0"),
          runner,
          tmpDir: tmp,
        }),
      ),
    ).resolves.toBe(
      `GatoJS checkout in ${source} has version 2.0.0, the project uses 1.9.0`,
    );
  });
});

describe("cloneSourceVersion of a gato/ tag", () => {
  beforeEach(async () => {
    await staleStubVersion(source);
    await git("git", ["-C", source, "add", "-A"]);
    await git("git", ["-C", source, "commit", "-q", "--no-verify", "-m", "v2"]);
    await git("git", ["-C", source, "tag", "-a", "v2.0.0", "-m", "2.0.0"]);
  });

  it("accepts the clone when gato/gato.json has the requested version", async () => {
    const cloned = await cloneSourceVersion({
      source,
      version: "2.0.0",
      runner: spawnRunner,
      tmpDir: tmp,
      name: "target",
    });
    expect(cloned).toBe(join(tmp, "target"));
    expect(
      JSON.parse(await readFile(join(cloned, "gato/gato.json"), "utf8"))
        .version,
    ).toBe("2.0.0");
  });

  it("refuses a tag whose gato/gato.json has another version", async () => {
    await editJson(source, "gato/gato.json", (json) => {
      json.version = "2.0.1";
    });
    await git("git", ["-C", source, "add", "-A"]);
    await git("git", [
      "-C",
      source,
      "commit",
      "-q",
      "--no-verify",
      "-m",
      "bad",
    ]);
    await git("git", ["-C", source, "tag", "-f", "-a", "v2.0.0", "-m", "x"]);
    await expect(
      messageOf(
        cloneSourceVersion({
          source,
          version: "2.0.0",
          runner: spawnRunner,
          tmpDir: tmp,
          name: "target",
        }),
      ),
    ).resolves.toBe(
      `GatoJS checkout in ${join(tmp, "target")} has version 2.0.1, expected 2.0.0`,
    );
  });
});

describe("updateFromSource with a bundle from a gato/ checkout", () => {
  let kitDir: string;
  let projectDir: string;
  let tmpRoot: string;

  beforeEach(async () => {
    kitDir = await makeTaggedKit(async (kit) => {
      await writeFile(
        join(kit, "src/features/auth/module.ts"),
        'export default { key: "auth", version: "v0.2.0" };\n',
      );
    });
    projectDir = await createProjectFromTag(kitDir, "app", []);
    tmpRoot = await makeTempDir("gato-layout-update-root-");
    runner = vi.fn<Runner>(async (command, args, cwd) => {
      if (command === "git") {
        await spawnRunner(command, args, cwd);
      }
    });
  });

  async function bundleWithGatoConfig(version: string): Promise<string> {
    const bundleDir = await makeTempDir("gato-layout-bundle-");
    await mkdir(join(bundleDir, "gato"));
    const config = JSON.parse(
      await readFile(join(source, "gato/gato.json"), "utf8"),
    ) as Record<string, unknown>;
    await writeFile(
      join(bundleDir, "gato/gato.json"),
      JSON.stringify({ ...config, version }, null, 2),
    );
    return bundleDir;
  }

  function run(bundleKitDir: string) {
    return updateFromSource({
      projectDir,
      args: {
        version: "0.2.0",
        kit: kitDir,
        fromKit: null,
        dryRun: false,
        install: false,
      },
      envSource: undefined,
      bundleKitDir,
      runner,
      log: () => {},
      tmpRoot,
    });
  }

  it("reads the bundle version from gato/gato.json and refuses another target", async () => {
    const bundleDir = await bundleWithGatoConfig("0.3.0");
    await expect(messageOf(run(bundleDir))).resolves.toBe(
      "The bundle comes from GatoJS 0.3.0, but the update targets 0.2.0",
    );
    expect(runner.mock.calls.filter(([name]) => name === "node")).toEqual([]);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("treats a bundle directory with an empty gato/ folder as no bundle and delegates to the target clone", async () => {
    const bundleDir = await makeTempDir("gato-layout-bundle-");
    await mkdir(join(bundleDir, "gato"));
    expect(await run(bundleDir)).toEqual({ exitCode: 0 });
    const clone = runner.mock.calls.find(([name]) => name === "git");
    const clonePath = clone?.[1][clone[1].length - 1] as string;
    expect(clonePath).toMatch(/\/gato-update-[^/]+\/target$/);
    expect(runner.mock.calls.filter(([name]) => name === "node")).toEqual([
      [
        "node",
        [
          join(clonePath, ".gato/bin/gato.mjs"),
          "update",
          "0.2.0",
          "--from-source",
          clonePath,
          "--source",
          kitDir,
          "--no-install",
        ],
        projectDir,
      ],
    ]);
  });

  it("updates in process when gato/gato.json matches the target, ignoring a stub kit/kit.json", async () => {
    const bundleDir = await bundleWithGatoConfig("0.2.0");
    await mkdir(join(bundleDir, "kit"));
    await writeFile(
      join(bundleDir, "kit/kit.json"),
      JSON.stringify({
        version: "0.0.1",
        repo: "https://github.com/webamigos/gatojs.git",
        kitFormat: 13,
        kitOnly: ["**"],
        placeholders: {
          projectName: "Gato Project",
          projectSlug: "gato-project",
          projectSnake: "gato_project",
        },
        placeholderFiles: [],
        generatedFiles: [],
        managedFiles: [],
      }),
    );
    expect(await run(bundleDir)).toEqual({ exitCode: 0 });
    expect(runner.mock.calls.filter(([name]) => name === "node")).toEqual([]);
    expect(
      await readFile(join(projectDir, "src/features/auth/module.ts"), "utf8"),
    ).toBe('export default { key: "auth", version: "v0.2.0" };\n');
  });
});
