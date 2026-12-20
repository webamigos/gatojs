/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawn as spawnChild } from "node:child_process";
import dotenv from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { probePort } from "./dev-database-hint";

const DEFAULT_PORT = 3000;
const PROBE_TIMEOUT_MS = 300;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
const DIGITS = /^\d+$/;

type Env = Record<string, string | undefined>;

type PortFlag = { port: string; start: number; length: number };

function findPortFlag(args: string[]): PortFlag | null {
  for (const [index, arg] of args.entries()) {
    if (arg.startsWith("--port=")) {
      return { port: arg.slice("--port=".length), start: index, length: 1 };
    }
    const next = args[index + 1];
    if ((arg === "--port" || arg === "-p") && next !== undefined) {
      return { port: next, start: index, length: 2 };
    }
  }
  return null;
}

function withoutPortFlag(args: string[]): string[] {
  const flag = findPortFlag(args);
  if (flag === null) {
    return args;
  }
  return [
    ...args.slice(0, flag.start),
    ...args.slice(flag.start + flag.length),
  ];
}

function localAppUrl(appUrl: string | undefined): URL | null {
  if (appUrl === undefined) {
    return null;
  }
  try {
    const url = new URL(appUrl);
    return LOCAL_HOSTS.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

function appUrlPort(appUrl: string | undefined): number | null {
  const url = localAppUrl(appUrl);
  if (url === null || url.port === "") {
    return null;
  }
  return Number(url.port);
}

export function devPort({ args, env }: { args: string[]; env: Env }): number {
  const flag = findPortFlag(args);
  if (flag !== null && DIGITS.test(flag.port)) {
    return Number(flag.port);
  }
  const port = env.PORT;
  if (port !== undefined && DIGITS.test(port)) {
    return Number(port);
  }
  return appUrlPort(env.APP_URL) ?? DEFAULT_PORT;
}

export function appUrlMismatch({
  port,
  appUrl,
}: {
  port: number;
  appUrl: string | undefined;
}): string | null {
  const url = localAppUrl(appUrl);
  if (url === null) {
    return null;
  }
  const urlPort = url.port === "" ? null : Number(url.port);
  if (urlPort === port) {
    return null;
  }
  return `APP_URL is ${appUrl} but the dev server uses port ${port}, so sign-in will fail. Set APP_URL=http://localhost:${port} in .env.`;
}

function busyMessage(port: number): string {
  return `Port ${port} is busy. Stop the other server, or set PORT=<free port> and APP_URL=http://localhost:<free port> in .env.`;
}

type MainDeps = {
  args: string[];
  env: Env;
  readDotenv: () => Record<string, string>;
  isPortBusy: (port: number) => Promise<boolean>;
  spawn: (command: string, args: string[]) => Promise<number>;
  error: (message: string) => void;
};

export async function main(deps: MainDeps): Promise<number> {
  const env = { ...deps.readDotenv(), ...deps.env };
  const port = devPort({ args: deps.args, env });
  if (await deps.isPortBusy(port)) {
    deps.error(busyMessage(port));
    return 1;
  }
  const mismatch = appUrlMismatch({ port, appUrl: env.APP_URL });
  if (mismatch !== null) {
    deps.error(mismatch);
  }
  return deps.spawn("next", [
    "dev",
    "--port",
    String(port),
    ...withoutPortFlag(deps.args),
  ]);
}

function readDotenv(root: string): Record<string, string> {
  const path = join(root, ".env");
  return existsSync(path) ? dotenv.parse(readFileSync(path)) : {};
}

export async function isPortBusy(port: number): Promise<boolean> {
  const listening = await Promise.all(
    ["127.0.0.1", "::1"].map((host) =>
      probePort({ host, port }, PROBE_TIMEOUT_MS),
    ),
  );
  return listening.includes(true);
}

function runNext(command: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawnChild("npx", [command, ...args], {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.once("error", () => resolve(1));
    child.once("exit", (code, signal) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      resolve(code ?? (signal === null ? 1 : 130));
    });
  });
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  main({
    args: process.argv.slice(2),
    env: process.env,
    readDotenv: () => readDotenv(process.cwd()),
    isPortBusy,
    spawn: runNext,
    error: (message) => console.error(message),
  }).then((code) => process.exit(code));
}
