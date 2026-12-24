import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { bundleCli } from "./bundle-cli.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";
import { envWithoutNpm, runProcess } from "./run-process.js";

// WHY: the test bundles src/bin.ts and runs npm pack and npm install; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

afterAll(removeTempDirs);

describe("a project whose only dev dependency is the packed gato-cli", () => {
  it("has a local gato bin after npm install", async () => {
    const env = envWithoutNpm({
      npm_config_cache: await makeTempDir("gato-npm-cache-"),
      npm_config_update_notifier: "false",
    });
    const staged = await makeTempDir("gato-pack-");
    const { scripts, dependencies, devDependencies, ...manifest } = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as Record<string, unknown>;
    void scripts;
    void dependencies;
    void devDependencies;
    await writeFile(
      join(staged, "package.json"),
      JSON.stringify({ ...manifest, version: "7.8.9" }),
    );
    await bundleCli({
      outfile: join(staged, "dist/gato.mjs"),
      distribution: "npm",
      version: "7.8.9",
    });
    const pack = await runProcess(
      "npm",
      ["pack", "--offline", "--ignore-scripts"],
      { cwd: staged, env },
    );
    expect(pack.code, pack.stderr).toBe(0);

    const project = join(await makeTempDir("gato-pack-project-"), "app");
    await mkdir(project);
    await writeFile(
      join(project, "package.json"),
      JSON.stringify({
        private: true,
        devDependencies: { "gato-cli": `file:${staged}/gato-cli-7.8.9.tgz` },
      }),
    );
    const install = await runProcess(
      "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
      { cwd: project, env },
    );
    expect(install.code, install.stderr).toBe(0);
    expect(existsSync(join(project, "node_modules/.bin/gato"))).toBe(true);
    const gato = await runProcess(
      "npx",
      ["--no-install", "gato", "--version"],
      { cwd: project, env },
    );
    expect(gato).toEqual({ code: 0, stdout: "7.8.9\n", stderr: "" });
  });
});
