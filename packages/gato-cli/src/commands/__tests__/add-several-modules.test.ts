import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProject,
  IGNORE,
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState, writeState } from "../../manifest/state.js";
import type { Runner } from "../../process/runner.js";
import { add, addFromSource } from "../add.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const disk = vi.hoisted(() => ({ written: [] as string[] }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...original,
    writeFile: async (
      ...args: Parameters<typeof original.writeFile>
    ): Promise<void> => {
      disk.written.push(String(args[0]));
      return original.writeFile(...args);
    },
  };
});

const runCommand = promisify(execFile);

let kitDir: string;
let lines: string[];
let runner: ReturnType<typeof vi.fn<Runner>>;

const log = (line: string): void => {
  lines.push(line);
};

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function kitModule(
  name: string,
  requires: string[],
  dependencies: Record<string, string>,
  env: { name: string; example: string }[] = [],
): Promise<void> {
  await put(
    kitDir,
    `gato/modules/${name}.json`,
    JSON.stringify({
      name,
      version: "1.0.0",
      description: name,
      requires,
      files: [`src/features/${name}/**`],
      dependencies,
      env,
    }),
  );
  await put(
    kitDir,
    `src/features/${name}/module.ts`,
    `export default { key: "${name}" };\n`,
  );
}

function trackKitFiles() {
  return runCommand("git", ["-C", kitDir, "add", "-A"]);
}

function addTo(projectDir: string, modules: string[], install = false) {
  return add({ projectDir, modules, kitDir, install, runner, log });
}

async function installedModules(dir: string): Promise<string[]> {
  return Object.keys((await readState(dir)).modules).sort();
}

async function dependenciesOf(dir: string): Promise<Record<string, string>> {
  const text = await readFile(join(dir, "package.json"), "utf8");
  return (JSON.parse(text) as { dependencies: Record<string, string> })
    .dependencies;
}

function linesStartingWith(prefix: string): string[] {
  return lines.filter((line) => line.startsWith(prefix));
}

async function expectRefused(
  dir: string,
  modules: string[],
  message: string,
): Promise<void> {
  const before = await snapshotDir(dir, IGNORE);
  await expect(addTo(dir, modules, true)).rejects.toThrow(new Error(message));
  expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  expect(runner).not.toHaveBeenCalled();
  expect(lines).toEqual([]);
}

beforeEach(async () => {
  lines = [];
  runner = vi.fn<Runner>(async () => {});
  kitDir = await makeKitRepo("source");
  await kitModule("alpha", ["zeta"], { "alpha-lib": "^1.0.0" });
  await kitModule("beta", [], { "beta-lib": "^2.0.0" });
  await kitModule("reports", ["zeta"], {});
  await kitModule("zeta", [], { "zeta-lib": "^3.0.0" });
  await trackKitFiles();
});

afterEach(async () => {
  await removeTempDirs();
});

describe("add with several modules", () => {
  it("adds the files, npm dependencies and state entries of every given module", async () => {
    const dir = await createProject("app", []);

    await addTo(dir, ["beta", "zeta"]);

    expect(
      await readFile(join(dir, "src/features/beta/module.ts"), "utf8"),
    ).toBe('export default { key: "beta" };\n');
    expect(
      await readFile(join(dir, "src/features/zeta/module.ts"), "utf8"),
    ).toBe('export default { key: "zeta" };\n');
    expect(await dependenciesOf(dir)).toMatchObject({
      "beta-lib": "^2.0.0",
      "zeta-lib": "^3.0.0",
    });
    expect(await installedModules(dir)).toEqual(["beta", "core", "zeta"]);
  });

  it("gives the same project as create with both modules", async () => {
    const viaAdd = await createProject("my-app", []);
    await addTo(viaAdd, ["needs-demo", "demo"]);
    const viaCreate = await createProject(
      "my-app",
      ["demo", "needs-demo"],
      "other",
    );
    expect(await snapshotDir(viaAdd, IGNORE)).toEqual(
      await snapshotDir(viaCreate, IGNORE),
    );
  });

  it("counts a name given twice once", async () => {
    const dir = await createProject("app", []);

    expect(await addTo(dir, ["beta", "beta"])).toEqual({ added: ["beta"] });

    expect(await installedModules(dir)).toEqual(["beta", "core"]);
  });

  it.each([[["demo", "needs-demo"]], [["needs-demo", "demo"]]])(
    "adds a module and the one it requires once each, for %j",
    async (modules) => {
      const dir = await createProject("app", []);

      expect(await addTo(dir, modules)).toEqual({
        added: ["demo", "needs-demo"],
      });
    },
  );

  it.each([[["alpha"]], [["alpha", "zeta"]], [["zeta", "alpha"]]])(
    "adds a required module once and reports the names in order, for %j",
    async (modules) => {
      const dir = await createProject("app", []);

      expect(await addTo(dir, modules)).toEqual({ added: ["alpha", "zeta"] });
    },
  );

  it.each([[["alpha", "reports"]], [["reports", "alpha"]]])(
    "adds a dependency shared by two modules once, for %j",
    async (modules) => {
      const dir = await createProject("app", []);

      expect(await addTo(dir, modules)).toEqual({
        added: ["alpha", "reports", "zeta"],
      });
      expect(await installedModules(dir)).toEqual([
        "alpha",
        "core",
        "reports",
        "zeta",
      ]);
    },
  );

  it("adds two modules that require each other once each", async () => {
    await kitModule("ping", ["pong"], {});
    await kitModule("pong", ["ping"], {});
    await trackKitFiles();
    const dir = await createProject("app", []);

    const { added } = await addTo(dir, ["pong", "ping"]);

    expect(added).toEqual(["ping", "pong"]);
  });

  it("leaves an installed dependency alone and adds the rest", async () => {
    const dir = await createProject("app", ["demo"]);
    await put(dir, "src/features/demo/module.ts", "export default 42;\n");

    const { added } = await addTo(dir, ["needs-demo", "beta"]);

    expect(added).toEqual(["beta", "needs-demo"]);
    expect(
      await readFile(join(dir, "src/features/demo/module.ts"), "utf8"),
    ).toBe("export default 42;\n");
  });
});

describe("add with several modules: work done once", () => {
  it("writes the generated .env.example once and runs npm install once", async () => {
    await kitModule("mail-a", [], {}, [{ name: "MAIL_A_URL", example: "a" }]);
    await kitModule("mail-b", [], {}, [{ name: "MAIL_B_URL", example: "b" }]);
    await trackKitFiles();
    const dir = await createProject("app", []);
    disk.written = [];

    await addTo(dir, ["mail-a", "mail-b"], true);

    expect(
      disk.written.filter((path) => path === join(dir, ".env.example")),
    ).toHaveLength(1);
    const example = await readFile(join(dir, ".env.example"), "utf8");
    expect(example).toContain("MAIL_A_URL=");
    expect(example).toContain("MAIL_B_URL=");
    expect(runner.mock.calls).toEqual([["npm", ["install"], dir]]);
  });

  it("clones GatoJS once and removes the clone", async () => {
    const dir = await createProject("app", []);
    const tmpRoot = await makeTempDir();
    runner.mockImplementation(async (command, args) => {
      if (command === "git" && args.includes("clone")) {
        await cp(kitDir, args.at(-1) as string, { recursive: true });
      }
    });

    const { added } = await addFromSource({
      projectDir: dir,
      modules: ["zeta", "beta"],
      kitFlag: "https://example.com/org/gatojs.git",
      envSource: undefined,
      install: true,
      runner,
      log,
      tmpRoot,
    });

    expect(added).toEqual(["beta", "zeta"]);
    expect(
      runner.mock.calls.filter(([, args]) => args.includes("clone")),
    ).toHaveLength(1);
    expect(
      runner.mock.calls.filter(([command]) => command === "npm"),
    ).toHaveLength(1);
    expect(await readdir(tmpRoot)).toEqual([]);
  });
});

describe("add with several modules: one bad name stops everything", () => {
  it.each([[["beta", "nope"]], [["nope", "beta"]]])(
    "an unknown module in %j",
    async (modules) => {
      await expectRefused(
        await createProject("app", []),
        modules,
        "Unknown module: nope. Available: alpha, beta, demo, needs-demo, reports, zeta",
      );
    },
  );

  it("a path as the second name", async () => {
    await expectRefused(
      await createProject("app", []),
      ["beta", "../x"],
      "Unknown module: ../x. Available: alpha, beta, demo, needs-demo, reports, zeta",
    );
  });

  it.each([[["constructor"]], [["beta", "constructor"]]])(
    "a name that every object has, in %j, is unknown",
    async (modules) => {
      await expectRefused(
        await createProject("app", []),
        modules,
        "Unknown module: constructor. Available: alpha, beta, demo, needs-demo, reports, zeta",
      );
    },
  );

  it.each([[["demo", "nope"]], [["nope", "demo"]]])(
    "an installed and an unknown module in %j",
    async (modules) => {
      const dir = await createProject("app", ["demo"]);
      const before = await snapshotDir(dir, IGNORE);

      await expect(addTo(dir, modules, true)).rejects.toThrow(
        /^(?:Module demo is already installed|Unknown module: nope\. Available: alpha, beta, demo, needs-demo, reports, zeta)$/,
      );

      expect(await snapshotDir(dir, IGNORE)).toEqual(before);
      expect(runner).not.toHaveBeenCalled();
      expect(lines).toEqual([]);
    },
  );

  it.each([
    [["beta", "demo"], "Module demo is already installed"],
    [["demo", "beta"], "Module demo is already installed"],
    [["demo", "demo"], "Module demo is already installed"],
    [["beta", "core"], "Module core is already installed"],
    [["core", "demo"], "Modules core, demo are already installed"],
    [["core", "beta", "demo"], "Modules core, demo are already installed"],
  ])("installed modules in %j", async (modules, message) => {
    await expectRefused(await createProject("app", ["demo"]), modules, message);
  });

  it.each([[["beta", "zeta"]], [["zeta", "beta"]]])(
    "a project module in %j",
    async (modules) => {
      const dir = await createProject("app", []);
      const state = await readState(dir);
      await writeState(dir, {
        ...state,
        projectModules: {
          zeta: {
            manifest: {
              name: "zeta",
              version: "1.0.0",
              description: "project module",
              requires: [],
              files: ["src/features/zeta/**"],
              dependencies: {},
              devDependencies: {},
              env: [],
              schemaRelations: [],
              compose: null,
              selfhostCompose: null,
              ciSteps: null,
              workspaces: [],
              scripts: {},
              verify: null,
            },
          },
        },
      });
      await expectRefused(
        dir,
        modules,
        "Module zeta is a project module; rename it or remove its projectModules entry",
      );
    },
  );

  it("a second module that needs a newer core", async () => {
    await put(
      kitDir,
      "gato/modules/zeta.json",
      JSON.stringify({
        name: "zeta",
        version: "1.0.0",
        description: "zeta",
        requiresCore: ">=9.0.0",
        files: ["src/features/zeta/**"],
      }),
    );
    await expectRefused(
      await createProject("app", []),
      ["beta", "zeta"],
      "module zeta requires core >=9.0.0, installed 0.2.0",
    );
  });

  it("existing files of all modules are listed together", async () => {
    const dir = await createProject("app", []);
    await put(dir, "src/features/zeta/module.ts", "mine\n");
    await put(dir, "src/features/beta/module.ts", "mine\n");
    await put(dir, "src/features/reports/module.ts", "mine\n");
    await expectRefused(
      dir,
      ["reports", "beta", "demo"],
      "Files already exist; stopped without changes:\n  src/features/beta/module.ts\n  src/features/reports/module.ts\n  src/features/zeta/module.ts",
    );
  });
});

describe("add with several modules: a copy that fails", () => {
  it.each(["beta", "zeta"])(
    "leaves nothing of either module when %s cannot be copied",
    async (broken) => {
      await rm(join(kitDir, `src/features/${broken}/module.ts`));
      const dir = await createProject("app", []);
      const before = await snapshotDir(dir, IGNORE);

      await expect(addTo(dir, ["beta", "zeta"], true)).rejects.toMatchObject({
        code: "ENOENT",
      });

      expect(await snapshotDir(dir, IGNORE)).toEqual(before);
      expect(existsSync(join(dir, "src/features/beta"))).toBe(false);
      expect(existsSync(join(dir, "src/features/zeta"))).toBe(false);
      expect(runner).not.toHaveBeenCalled();
      expect(lines).toEqual([]);
    },
  );
});

describe("add with several modules: hints", () => {
  it.each([
    [["needs-demo"], "npx prisma migrate dev --name add-needs-demo"],
    [["beta", "beta"], "npx prisma migrate dev --name add-beta"],
    [["beta", "zeta"], "npx prisma migrate dev --name add-beta-zeta"],
    [["zeta", "beta"], "npx prisma migrate dev --name add-zeta-beta"],
    [
      ["needs-demo", "beta", "needs-demo"],
      "npx prisma migrate dev --name add-needs-demo-beta",
    ],
  ])("%j gives one migrate line", async (modules, line) => {
    const dir = await createProject("app", []);

    await addTo(dir, modules);

    expect(linesStartingWith("npx prisma")).toEqual([line]);
  });

  it("gives one organization setup line per module that has a setup", async () => {
    await put(kitDir, "src/features/beta/setup.ts", "export {};\n");
    await put(kitDir, "src/features/zeta/setup.ts", "export {};\n");
    await trackKitFiles();
    const dir = await createProject("app", []);

    await addTo(dir, ["beta", "alpha"]);

    expect(linesStartingWith("Existing organizations")).toEqual([
      "Existing organizations did not run beta's setup: npm run setup:organizations -- --module beta",
      "Existing organizations did not run zeta's setup: npm run setup:organizations -- --module zeta",
    ]);
  });
});

describe("add with several modules: npm install fails", () => {
  it.each([
    [
      ["beta", "zeta"],
      "Modules added, but npm install failed. Run: npm install",
    ],
    [["needs-demo"], "Module added, but npm install failed. Run: npm install"],
    [
      ["beta", "beta"],
      "Module added, but npm install failed. Run: npm install",
    ],
  ])("%j", async (modules, message) => {
    const dir = await createProject("app", []);
    runner.mockRejectedValueOnce(new Error("offline"));

    await expect(addTo(dir, modules, true)).rejects.toThrow(new Error(message));

    expect(await installedModules(dir)).toEqual(
      expect.arrayContaining(modules),
    );
    expect(linesStartingWith("npx prisma")).toEqual([]);
  });
});
