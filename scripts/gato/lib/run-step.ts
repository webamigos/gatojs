import { spawn } from "node:child_process";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

type StepOptions = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  logFile: string;
  signal: AbortSignal;
};

const TERMINATION_GRACE_MS = 3_000;
const POLL_MS = 50;

function signalGroup(leader: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-leader, signal);
    return true;
  } catch {
    return false;
  }
}

async function stopGroup(leader: number): Promise<void> {
  signalGroup(leader, "SIGTERM");
  const deadline = performance.now() + TERMINATION_GRACE_MS;
  while (performance.now() < deadline) {
    if (!signalGroup(leader, 0)) {
      return;
    }
    await sleep(POLL_MS);
  }
  signalGroup(leader, "SIGKILL");
}

function failureOf(
  code: number | null,
  signal: NodeJS.Signals | null,
): string | null {
  if (signal !== null) {
    return `killed by ${signal}`;
  }
  return code === 0 ? null : `exit code ${code}`;
}

async function execute(
  [program, ...args]: readonly string[],
  { cwd, env, signal }: StepOptions,
  output: number,
): Promise<string | null> {
  const child = spawn(program, args, {
    cwd,
    env,
    // WHY: a group of its own, so that stopping npm also stops what npm has started.
    detached: true,
    stdio: ["ignore", output, output],
  });
  let stopped: Promise<void> | undefined;
  const stop = () => {
    if (child.pid !== undefined) {
      stopped = stopGroup(child.pid);
    }
  };
  signal.addEventListener("abort", stop, { once: true });
  const failure = await new Promise<string | null>((resolve) => {
    child.on("error", (error) => resolve(error.message));
    child.on("close", (code, killedBy) => resolve(failureOf(code, killedBy)));
  });
  signal.removeEventListener("abort", stop);
  await stopped;
  return failure;
}

export async function runStep(
  command: readonly string[],
  options: StepOptions,
): Promise<{ ok: boolean }> {
  const { logFile, signal } = options;
  if (signal.aborted) {
    fs.appendFileSync(logFile, "not started: the check was stopped\n");
    return { ok: false };
  }
  const output = fs.openSync(logFile, "a");
  try {
    const failure = await execute(command, options, output);
    if (failure !== null) {
      fs.appendFileSync(logFile, `${failure}\n`);
    }
    return { ok: failure === null && !signal.aborted };
  } finally {
    fs.closeSync(output);
  }
}
