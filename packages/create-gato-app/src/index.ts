#!/usr/bin/env node
/* eslint-disable no-console -- the CLI entry point: the console is its output */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { clackPrompter, clackUi, plainUi } from "./clack-ui.js";
import { run } from "./cli.js";
import { gatoBinPath } from "./gato-bin.js";
import { isPortBusy } from "./port-probe.js";
import { ghAuthToken, spawnProcess } from "./process.js";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const gatoPackageJsonPath = createRequire(import.meta.url).resolve(
  "gato-cli/package.json",
);
const gatoBin = gatoBinPath(
  gatoPackageJsonPath,
  JSON.parse(readFileSync(gatoPackageJsonPath, "utf8")),
);

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

run(process.argv.slice(2), {
  platform: process.platform,
  nodeVersion: process.version,
  nodePath: process.execPath,
  gatoBin,
  env: process.env,
  cwd: process.cwd(),
  homeDir: homedir(),
  packageVersion: packageJson.version,
  fetch: (url, init) => fetch(url, init),
  spawn: spawnProcess,
  ghAuthToken,
  makeTempDir: () => mkdtemp(join(tmpdir(), "create-gato-app-")),
  removeDir: (dir) => rm(dir, { recursive: true, force: true }),
  interactive,
  prompter: clackPrompter,
  ui: process.stdout.isTTY ? clackUi : plainUi,
  isPortBusy,
  randomBytes: (size) => randomBytes(size),
  log: (line) => console.log(line),
  error: (line) => console.error(line),
}).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
