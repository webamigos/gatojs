import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "./helpers.js";
import { envWithoutNpm, runProcess } from "./run-process.js";

// WHY: the tests run node and npm as subprocesses; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const gatoBundle = resolve(packageRoot, "../../.gato/bin/gato.mjs");

const SHIM = '#!/usr/bin/env node\nimport "../../../.gato/bin/gato.mjs";\n';
const WRITE_REAL =
  "node -e \"const fs=require('fs');fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/gato.mjs','REAL')\"";

let root: string;
let cliDir: string;
let binFile: string;

beforeEach(async () => {
  root = await makeTempDir("gato-link-bin-");
  cliDir = join(root, "packages/gato-cli");
  binFile = join(cliDir, "dist/gato.mjs");
  await mkdir(cliDir, { recursive: true });
  await copyFile(
    join(packageRoot, "link-workspace-bin.mjs"),
    join(cliDir, "link-workspace-bin.mjs"),
  );
});

afterEach(removeTempDirs);

async function writeBin(content: string): Promise<void> {
  await mkdir(dirname(binFile), { recursive: true });
  await writeFile(binFile, content);
}

async function runScript(npmCommand: string | undefined): Promise<void> {
  const outcome = await runProcess("node", ["link-workspace-bin.mjs"], {
    cwd: cliDir,
    env: envWithoutNpm(
      npmCommand === undefined ? {} : { npm_command: npmCommand },
    ),
  });
  expect(outcome).toEqual({ code: 0, stdout: "", stderr: "" });
}

describe("link-workspace-bin.mjs", () => {
  it("npm ci without dist writes a shim that imports the committed bundle", async () => {
    await runScript("ci");
    expect(await readFile(binFile, "utf8")).toBe(SHIM);
  });

  it("npm install replaces an older dist/gato.mjs with the shim", async () => {
    await writeBin("OLD");
    await runScript("install");
    expect(await readFile(binFile, "utf8")).toBe(SHIM);
  });

  it.each(["pack", "publish", "stage", "run-script", undefined])(
    "npm_command %s keeps the real bundle in dist",
    async (npmCommand) => {
      await writeBin("REAL");
      await runScript(npmCommand);
      expect(await readFile(binFile, "utf8")).toBe("REAL");
    },
  );

  it("npm pack without dist writes no shim", async () => {
    await runScript("pack");
    expect(existsSync(binFile)).toBe(false);
  });
});

describe.runIf(existsSync(gatoBundle))(
  "npm in a workspace with gato-cli",
  () => {
    let env: NodeJS.ProcessEnv;
    let version: string;

    async function writeWorkspace(
      scripts: Record<string, string> = {},
    ): Promise<void> {
      const { dependencies, devDependencies, ...manifest } = JSON.parse(
        await readFile(join(packageRoot, "package.json"), "utf8"),
      ) as Record<string, unknown> & {
        version: string;
        scripts: Record<string, string>;
      };
      void dependencies;
      void devDependencies;
      version = manifest.version;
      await writeFile(
        join(cliDir, "package.json"),
        JSON.stringify({
          ...manifest,
          scripts: { ...manifest.scripts, ...scripts },
        }),
      );
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({ private: true, workspaces: ["packages/*"] }),
      );
      await mkdir(join(root, ".gato/bin"), { recursive: true });
      await copyFile(gatoBundle, join(root, ".gato/bin/gato.mjs"));
    }

    beforeEach(async () => {
      env = envWithoutNpm({
        npm_config_cache: await makeTempDir("gato-npm-cache-"),
        npm_config_update_notifier: "false",
      });
    });

    it("npm install links a gato bin that runs the committed bundle", async () => {
      await writeWorkspace();
      const install = await runProcess(
        "npm",
        ["install", "--offline", "--no-audit", "--no-fund"],
        { cwd: root, env },
      );
      expect(install.code, install.stderr).toBe(0);
      expect(existsSync(join(root, "node_modules/.bin/gato"))).toBe(true);
      const gato = await runProcess(
        "npx",
        ["--no-install", "gato", "--version"],
        { cwd: root, env },
      );
      expect(gato).toEqual({ code: 0, stdout: `${version}\n`, stderr: "" });
    });

    it.each([
      ["npm install", []],
      ["npm install --ignore-scripts", ["--ignore-scripts"]],
    ])(
      "%s succeeds and links no bin when the workspace holds only package.json",
      async (_name, flags) => {
        await writeWorkspace();
        await rm(join(cliDir, "link-workspace-bin.mjs"));
        await rm(join(root, ".gato"), { recursive: true });
        const install = await runProcess(
          "npm",
          ["install", "--offline", "--no-audit", "--no-fund", ...flags],
          { cwd: root, env },
        );
        expect(install.code, install.stderr).toBe(0);
        expect(await readdir(cliDir)).toEqual(["package.json"]);
        const installed = await readdir(join(root, "node_modules"), {
          recursive: true,
        });
        expect(installed).toContain("gato-cli");
        expect(installed).not.toContain(".bin/gato");
      },
    );

    it("npm install fails with the error of a link-workspace-bin.mjs that throws", async () => {
      await writeWorkspace();
      await writeFile(
        join(cliDir, "link-workspace-bin.mjs"),
        'throw new Error("planted shim failure");\n',
      );
      const install = await runProcess(
        "npm",
        ["install", "--offline", "--no-audit", "--no-fund"],
        { cwd: root, env },
      );
      expect(install.code).toBe(1);
      expect(install.stderr).toContain("planted shim failure");
    });

    it("npm pack ships the bundle prepack built, not the shim", async () => {
      await writeWorkspace({ prepack: WRITE_REAL });
      const pack = await runProcess(
        "npm",
        ["pack", "--offline", "--pack-destination", root],
        { cwd: cliDir, env },
      );
      expect(pack.code, pack.stderr).toBe(0);
      const packed = await runProcess(
        "tar",
        ["-xzOf", `gato-cli-${version}.tgz`, "package/dist/gato.mjs"],
        { cwd: root },
      );
      expect(packed).toEqual({ code: 0, stdout: "REAL", stderr: "" });
    });
  },
);
