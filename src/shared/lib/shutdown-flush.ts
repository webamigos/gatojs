import { errorNameOf } from "@/shared/lib/error-name";

export const SHUTDOWN_FLUSH_TIMEOUT_MS = 5000;

export interface ShutdownFlushStep {
  name: string;
  run(): Promise<void>;
}

export interface ShutdownFlushTarget {
  on(event: "SIGTERM" | "SIGINT", listener: () => void): unknown;
  exit(code?: number): void;
}

const INSTALLED_KEY = Symbol.for("gatojs.shutdown-flush");

type InstalledRegistry = { [INSTALLED_KEY]?: WeakSet<ShutdownFlushTarget> };

function installedTargets(): WeakSet<ShutdownFlushTarget> {
  const registry = globalThis as InstalledRegistry;
  registry[INSTALLED_KEY] ??= new WeakSet<ShutdownFlushTarget>();
  return registry[INSTALLED_KEY];
}

async function runSteps(steps: readonly ShutdownFlushStep[]): Promise<void> {
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      process.stderr.write(
        `shutdown flush step "${step.name}" failed: ${errorNameOf(error)}\n`,
      );
    }
  }
}

async function runWithinTimeout(
  steps: readonly ShutdownFlushStep[],
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      process.stderr.write(`shutdown flush timed out after ${timeoutMs} ms\n`);
      resolve();
    }, timeoutMs);
  });
  try {
    await Promise.race([runSteps(steps), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export function installShutdownFlush(input: {
  steps: readonly ShutdownFlushStep[];
  timeoutMs: number;
  target?: ShutdownFlushTarget;
  env?: Record<string, string | undefined>;
}): void {
  const target = input.target ?? (process as ShutdownFlushTarget);
  const env = input.env ?? process.env;
  if (env.NEXT_MANUAL_SIG_HANDLE) {
    return;
  }
  const installed = installedTargets();
  if (installed.has(target)) {
    return;
  }
  installed.add(target);

  let armed = false;
  const arm = () => {
    if (armed) {
      return;
    }
    armed = true;
    const originalExit = target.exit.bind(target);
    let flushing = false;
    target.exit = (code?: number) => {
      if (flushing) {
        return;
      }
      flushing = true;
      void runWithinTimeout(input.steps, input.timeoutMs).then(() =>
        originalExit(code),
      );
    };
  };

  target.on("SIGTERM", arm);
  target.on("SIGINT", arm);
}
