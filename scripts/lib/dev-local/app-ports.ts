import { devPort, localAppUrl } from "../../dev";
import { takeFreePort } from "./ports";

const DEFAULT_WORKER_PORT = 3100;
const MAX_PORT = 65535;
const PROVIDER_CLIENT_ID = /^AUTH_[A-Z0-9_]+_CLIENT_ID$/;
const PROVIDER_NOTE =
  "Sign-in through an outside provider (such as Google or GitHub) works only on the address registered there, so it can fail this time.";

type Env = Record<string, string | undefined>;

type IsFree = (port: number) => Promise<boolean>;

export type AppPortsPlan = {
  appPort: number;
  workerPort: number | null;
  appUrl: string;
  appEnv: Record<string, string>;
  workerEnv: Record<string, string>;
  notes: string[];
};

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

function hasOutsideProvider(env: Env): boolean {
  return Object.entries(env).some(
    ([name, value]) => PROVIDER_CLIENT_ID.test(name) && isSet(value?.trim()),
  );
}

function mayMove(env: Env, shellEnv: Env): boolean {
  if (isSet(shellEnv.PORT)) {
    return false;
  }
  return !isSet(env.APP_URL) || localAppUrl(env.APP_URL)?.protocol === "http:";
}

function urlOnPort(appUrl: string, port: number): string {
  const url = localAppUrl(appUrl);
  if (url?.protocol !== "http:") {
    return appUrl;
  }
  url.port = String(port);
  return url.href.replace(/\/$/, "");
}

function wantedWorkerPort(value: string | undefined): number | null {
  const text = value?.trim();
  if (!isSet(text)) {
    return DEFAULT_WORKER_PORT;
  }
  const port = Number(text);
  return /^\d+$/.test(text) && port >= 1 && port <= MAX_PORT ? port : null;
}

async function takeAppPort(
  { env, shellEnv }: { env: Env; shellEnv: Env },
  used: Set<number>,
  isFree: IsFree,
): Promise<{ wanted: number; port: number }> {
  const wanted = devPort({ args: [], env });
  if (mayMove(env, shellEnv)) {
    return { wanted, port: await takeFreePort("app", wanted, used, isFree) };
  }
  if (used.has(wanted) || !(await isFree(wanted))) {
    throw new Error(
      `Port ${wanted} is busy. Stop the program that uses it, or set another PORT.`,
    );
  }
  used.add(wanted);
  return { wanted, port: wanted };
}

export async function planAppPorts({
  env,
  shellEnv,
  hasWorker,
  usedPorts,
  isFree,
}: {
  env: Env;
  shellEnv: Env;
  hasWorker: boolean;
  usedPorts: number[];
  isFree: IsFree;
}): Promise<AppPortsPlan> {
  const used = new Set(usedPorts);
  const notes: string[] = [];

  const app = await takeAppPort({ env, shellEnv }, used, isFree);
  if (app.port !== app.wanted) {
    notes.push(
      `Port ${app.wanted} is busy: the app uses ${app.port} this time. APP_URL in .env is not changed.`,
    );
    if (hasOutsideProvider(env)) {
      notes.push(PROVIDER_NOTE);
    }
  }
  const appUrl = isSet(env.APP_URL)
    ? urlOnPort(env.APP_URL, app.port)
    : `http://localhost:${app.port}`;
  const appEnv: Record<string, string> =
    isSet(env.APP_URL) && appUrl !== env.APP_URL ? { APP_URL: appUrl } : {};

  const wantedWorker = hasWorker
    ? wantedWorkerPort(env.JOBS_WORKER_PORT)
    : null;
  const workerPort =
    wantedWorker === null
      ? null
      : await takeFreePort("worker", wantedWorker, used, isFree);
  const workerEnv = { ...appEnv };
  if (workerPort !== wantedWorker) {
    workerEnv.JOBS_WORKER_PORT = String(workerPort);
    notes.push(
      `Port ${wantedWorker} is busy: the worker uses ${workerPort} this time.`,
    );
  }
  return { appPort: app.port, workerPort, appUrl, appEnv, workerEnv, notes };
}
