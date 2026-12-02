import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";

const tmpDirs: string[] = [];

type ManifestSpec = {
  scripts?: Record<string, string>;
  verify?: string | null;
};

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

function manifest(name: string, spec: ManifestSpec) {
  return {
    name,
    version: "1.0.0",
    description: name,
    files: [`src/features/${name}/**`],
    ...spec,
  };
}

async function makeProject(options: {
  modules: Record<string, ManifestSpec>;
  projectModules?: Record<string, ManifestSpec>;
  packageJson: Record<string, unknown> | null;
}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wa-generate-scripts-"));
  tmpDirs.push(dir);
  const modules = Object.fromEntries(
    Object.entries(options.modules).map(([name, spec]) => [
      name,
      { version: "1.0.0", manifest: manifest(name, spec), files: {} },
    ]),
  );
  const projectModules = Object.fromEntries(
    Object.entries(options.projectModules ?? {}).map(([name, spec]) => [
      name,
      { manifest: manifest(name, spec) },
    ]),
  );
  await put(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["pl"],
      modules,
      projectModules,
    }),
  );
  if (options.packageJson !== null) {
    await put(
      dir,
      "package.json",
      `${JSON.stringify(options.packageJson, null, 2)}\n`,
    );
  }
  return dir;
}

async function readPackageJson(dir: string): Promise<{
  scripts: Record<string, string>;
}> {
  return JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("generate: manifest scripts in package.json", () => {
  it("adds a script a module declares and reports package.json in changed", async () => {
    const dir = await makeProject({
      modules: { jobs: { scripts: { "worker:build": "x" } } },
      packageJson: { name: "app", scripts: { dev: "next dev" } },
    });

    const { changed } = await generate(dir);

    expect((await readPackageJson(dir)).scripts).toEqual({
      dev: "next dev",
      "worker:build": "x",
    });
    expect(changed).toContain("package.json");
  });

  it("changes nothing on a second run", async () => {
    const dir = await makeProject({
      modules: {
        jobs: { scripts: { "worker:build": "x" }, verify: "npm run a" },
      },
      packageJson: { name: "app", scripts: { dev: "next dev" } },
    });
    await generate(dir);
    const first = await readFile(join(dir, "package.json"), "utf8");

    const { changed } = await generate(dir);

    expect(changed).toEqual([]);
    expect(await readFile(join(dir, "package.json"), "utf8")).toBe(first);
  });

  it("leaves package.json out of changed when it already has the module script", async () => {
    const dir = await makeProject({
      modules: { jobs: { scripts: { "worker:build": "x" } } },
      packageJson: { name: "app", scripts: { "worker:build": "x" } },
    });
    const before = await readFile(join(dir, "package.json"), "utf8");

    const { changed } = await generate(dir);

    expect(changed).not.toContain("package.json");
    expect(await readFile(join(dir, "package.json"), "utf8")).toBe(before);
  });

  it("rejects a project script with the same name and another value and keeps package.json", async () => {
    const dir = await makeProject({
      modules: { jobs: { scripts: { "worker:build": "x" } } },
      packageJson: { name: "app", scripts: { "worker:build": "y" } },
    });
    const before = await readFile(join(dir, "package.json"), "utf8");

    await expect(generate(dir)).rejects.toThrow(
      "package.json script worker:build is owned by module jobs",
    );
    expect(await readFile(join(dir, "package.json"), "utf8")).toBe(before);
  });

  it("composes verify:modules in registry order, kit modules before project modules", async () => {
    const dir = await makeProject({
      modules: { beta: { verify: "npm run beta" } },
      projectModules: { alpha: { verify: "npm run alpha" } },
      packageJson: { name: "app", scripts: { dev: "next dev" } },
    });

    await generate(dir);

    expect((await readPackageJson(dir)).scripts).toEqual({
      dev: "next dev",
      "verify:modules": "npm run beta && npm run alpha",
    });
  });

  it("deletes verify:modules when no module declares verify", async () => {
    const dir = await makeProject({
      modules: { beta: {} },
      packageJson: {
        name: "app",
        scripts: { dev: "next dev", "verify:modules": "npm run gone" },
      },
    });

    const { changed } = await generate(dir);

    expect((await readPackageJson(dir)).scripts).toEqual({ dev: "next dev" });
    expect(changed).toContain("package.json");
  });

  it("rejects with EISDIR when package.json is a directory", async () => {
    const dir = await makeProject({
      modules: { jobs: { scripts: { "worker:build": "x" } } },
      packageJson: null,
    });
    await mkdir(join(dir, "package.json"));

    await expect(generate(dir)).rejects.toThrow(/EISDIR/);
  });

  it("does not create package.json when the project has none", async () => {
    const dir = await makeProject({
      modules: { jobs: { scripts: { "worker:build": "x" } } },
      packageJson: null,
    });

    const { changed } = await generate(dir);

    await expect(stat(join(dir, "package.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(changed).not.toContain("package.json");
  });
});
