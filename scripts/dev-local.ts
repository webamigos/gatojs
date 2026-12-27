/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface as createPrompt } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { isPortBusy } from "./dev";
import { startChildren } from "./lib/dev-local/children";
import { isPortFree } from "./lib/dev-local/ports";
import { runDevLocal } from "./lib/dev-local/run";
import { project } from "../src/shared/config/project";
import type { GatoConfig } from "../src/shared/lib/modules/gato-config";

function runToExit(
  command: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.once("error", () => resolve(1));
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

function containersUsing(path: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["ps", "--filter", `volume=${path}`, "--format", "{{.Names}}"],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const fail = () => reject(new Error("docker ps failed"));
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.once("error", fail);
    child.once("close", (code) => {
      if (code !== 0) {
        fail();
        return;
      }
      resolve(output.split(/\r?\n/).filter((name) => name !== ""));
    });
  });
}

function saysDatabaseDoesNotExist(prismaErrors: string): boolean {
  return stripVTControlCharacters(prismaErrors)
    .split(/\r?\n/)
    .includes("Error: P1003");
}

function databaseIsEmpty(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "npx",
      [
        ...["prisma", "migrate", "diff", "--from-empty"],
        ...["--to-config-datasource", "--exit-code"],
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    const fail = () => reject(new Error("Cannot read the database"));
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      errors += chunk;
    });
    child.once("error", fail);
    child.once("close", (code) => {
      if (code === 0) {
        resolve(true);
        return;
      }
      if (code === 2) {
        resolve(false);
        return;
      }
      if (code === 1 && saysDatabaseDoesNotExist(errors)) {
        resolve(true);
        return;
      }
      process.stderr.write(errors);
      fail();
    });
  });
}

async function loadConfig(): Promise<GatoConfig> {
  const file = join(process.cwd(), "src/gato.config.ts");
  if (!existsSync(file)) {
    return {};
  }
  const { default: exported } = (await import(pathToFileURL(file).href)) as {
    default: GatoConfig | { default: GatoConfig };
  };
  // WHY: tsx loads the file as CommonJS in a project without "type": "module",
  // and its default export is then nested in another default.
  return "default" in exported ? exported.default : exported;
}

async function ask(question: string): Promise<string> {
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    return await prompt.question(`${question} `);
  } finally {
    prompt.close();
  }
}

const log = (message: string) => console.log(message);
const error = (message: string) => console.error(message);

runDevLocal(process.argv.slice(2), {
  root: process.cwd(),
  slug: project.slug,
  env: process.env,
  isFree: async (port) => (await isPortFree(port)) && !(await isPortBusy(port)),
  dockerRunning: () =>
    new Promise((resolve) => {
      const child = spawn("docker", ["info"], { stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("exit", (code) => resolve(code === 0));
    }),
  containersUsing,
  compose: (args, env) => runToExit("docker", ["compose", ...args], env),
  databaseIsEmpty,
  schema: (args) => runToExit("npx", args, { PRISMA_HIDE_UPDATE_MESSAGE: "1" }),
  loadConfig,
  start: (children) => startChildren(children, { log, error }),
  ask,
  log,
  error,
}).then((code) => process.exit(code));
