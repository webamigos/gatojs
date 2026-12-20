/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";
import { isPortFree } from "./lib/dev-local/ports";
import { runDevLocal, type Child } from "./lib/dev-local/run";
import { project } from "../src/shared/config/project";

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

function pipeWithPrefix(child: ChildProcess, name: string): void {
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) {
      createInterface({ input: stream }).on("line", (line) =>
        console.log(`[${name}] ${line}`),
      );
    }
  }
}

function startChildren(children: Child[]): Promise<number> {
  return new Promise((resolve) => {
    const running = children.map((spec) => {
      const child = spawn(spec.command, spec.args, {
        stdio: ["inherit", "pipe", "pipe"],
        env: process.env,
      });
      pipeWithPrefix(child, spec.name);
      return child;
    });
    let exitCode: number | undefined;
    const stopAll = (code: number) => {
      exitCode ??= code;
      running.forEach((child) => child.kill("SIGTERM"));
    };
    process.once("SIGINT", () => stopAll(130));
    process.once("SIGTERM", () => stopAll(130));
    let remaining = running.length;
    running.forEach((child) => {
      child.once("exit", (code) => {
        stopAll(code ?? 1);
        remaining -= 1;
        if (remaining === 0) {
          resolve(exitCode ?? 0);
        }
      });
    });
  });
}

async function ask(question: string): Promise<string> {
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    return await prompt.question(`${question} `);
  } finally {
    prompt.close();
  }
}

runDevLocal(process.argv.slice(2), {
  root: process.cwd(),
  slug: project.slug,
  env: process.env,
  isFree: isPortFree,
  dockerRunning: () =>
    new Promise((resolve) => {
      const child = spawn("docker", ["info"], { stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("exit", (code) => resolve(code === 0));
    }),
  compose: (args, env) => runToExit("docker", ["compose", ...args], env),
  schema: (args) => runToExit("npx", args),
  start: startChildren,
  ask,
  log: (message) => console.log(message),
  error: (message) => console.error(message),
}).then((code) => process.exit(code));
