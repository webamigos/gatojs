import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnProcess } from "../process.js";
import type { SpawnResult } from "../source-download.js";

const LOOPING_SCRIPT =
  "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)";

const BACKSTOP_MS = 2000;

export type LoopingChild = {
  result: Promise<SpawnResult>;
  cleanup(): Promise<void>;
};

function killByPidFile(pidFile: string): void {
  if (!existsSync(pidFile)) return;
  const pid = Number(readFileSync(pidFile, "utf8"));
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

export async function makePidDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "create-gato-app-child-"));
}

export function startLoopingChild(
  pidDir: string,
  name = "child",
): LoopingChild {
  const pidFile = join(pidDir, `${name}.pid`);
  const result = spawnProcess(
    process.execPath,
    ["-e", LOOPING_SCRIPT, pidFile],
    {
      stdio: "pipe",
    },
  );
  // WHY: without the fix the child would loop forever; SIGKILL (code 137) ends a red run fast instead of hanging it.
  const backstop = setTimeout(() => killByPidFile(pidFile), BACKSTOP_MS);
  return {
    result,
    cleanup: async () => {
      killByPidFile(pidFile);
      await result.catch(() => null);
      clearTimeout(backstop);
    },
  };
}

export async function removePidDir(pidDir: string): Promise<void> {
  await rm(pidDir, { recursive: true, force: true });
}
