/* eslint-disable no-console -- a command-line script: the console is its output */
import dotenv from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export type DatabaseTarget = { host: string; port: number };

const DEFAULT_POSTGRES_PORT = 5432;
const PROBE_TIMEOUT_MS = 300;

export function databaseTarget(url: string | undefined): DatabaseTarget | null {
  if (url === undefined || url === "") {
    return null;
  }
  try {
    const { hostname, port } = new URL(url);
    if (hostname === "") {
      return null;
    }
    return {
      host: hostname,
      port: port === "" ? DEFAULT_POSTGRES_PORT : Number(port),
    };
  } catch {
    return null;
  }
}

export function devDatabaseHint(
  target: DatabaseTarget | null,
  reachable: boolean,
): string | null {
  if (target === null || reachable) {
    return null;
  }
  return `No database at ${target.host}:${target.port} (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local`;
}

export function probePort(
  target: DatabaseTarget,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: target.host, port: target.port });
    const finish = (reachable: boolean) => {
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

type MainDeps = {
  env: Record<string, string | undefined>;
  probe: (target: DatabaseTarget) => Promise<boolean>;
  error: (message: string) => void;
};

export async function main(deps: MainDeps): Promise<number> {
  try {
    const target = databaseTarget(deps.env.DATABASE_URL);
    if (target === null) {
      return 0;
    }
    const hint = devDatabaseHint(target, await deps.probe(target));
    if (hint !== null) {
      deps.error(hint);
    }
  } catch {
    return 0;
  }
  return 0;
}

function readDotenv(root: string): Record<string, string> {
  const path = join(root, ".env");
  return existsSync(path) ? dotenv.parse(readFileSync(path)) : {};
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  main({
    env: { ...readDotenv(process.cwd()), ...process.env },
    probe: (target) => probePort(target, PROBE_TIMEOUT_MS),
    error: (message) => console.error(message),
  }).then((code) => process.exit(code));
}
