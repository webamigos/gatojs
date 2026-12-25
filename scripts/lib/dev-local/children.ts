import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { ProcessGroups } from "./process-group";
import type { Child } from "./run";

const GRACE_MS = 3_000;
const LAST_OUTPUT_MS = 500;
const REPEATED_SIGNAL_MS = 200;
const INTERRUPTED = 130;
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

type Output = {
  log: (line: string) => void;
  error: (line: string) => void;
};

function logWithPrefix(child: ChildProcess, name: string, output: Output) {
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) {
      createInterface({ input: stream }).on("line", (line) =>
        output.log(`[${name}] ${line}`),
      );
    }
  }
}

function startFailure(spec: Child, error: NodeJS.ErrnoException): string {
  const reason =
    error.code === "ENOENT" ? `${spec.command} not found` : error.message;
  return `Cannot start "${spec.name}": ${reason}`;
}

function startChild(
  spec: Child,
  groups: ProcessGroups,
  output: Output,
  onEnd: (code: number) => void,
): Promise<unknown> {
  // WHY: detached makes the child lead its own process group, so one signal reaches its whole tree;
  // stdin is a pipe, because a group outside the terminal's session cannot read the terminal.
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    env: { ...process.env, ...spec.env },
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  child.once("error", (error) => {
    output.error(startFailure(spec, error));
    onEnd(1);
  });
  if (child.pid === undefined) {
    return Promise.resolve();
  }
  groups.add(child.pid);
  logWithPrefix(child, spec.name, output);
  child.once("exit", (code) => onEnd(code ?? 1));
  return once(child, "close");
}

export async function startChildren(
  children: Child[],
  { graceMs = GRACE_MS, ...output }: Output & { graceMs?: number },
): Promise<number> {
  const groups = new ProcessGroups();
  const force = new AbortController();
  const firstEnd = Promise.withResolvers<number>();
  let interruptedAt: number | undefined;
  // WHY: npm and tsx pass on the Ctrl+C that the terminal has already sent to this process,
  // so a signal right after the first one is the same key press.
  const interrupt = () => {
    if (interruptedAt === undefined) {
      interruptedAt = Date.now();
      firstEnd.resolve(INTERRUPTED);
    } else if (Date.now() - interruptedAt > REPEATED_SIGNAL_MS) {
      force.abort();
    }
  };
  const killAll = () => groups.signal("SIGKILL");
  STOP_SIGNALS.forEach((signal) => process.on(signal, interrupt));
  process.once("exit", killAll);
  try {
    const closed = children.map((spec) =>
      startChild(spec, groups, output, firstEnd.resolve),
    );
    const code = await firstEnd.promise;
    groups.signal("SIGTERM");
    await groups.waitUntilGone(graceMs, force.signal);
    killAll();
    await Promise.race([Promise.all(closed), sleep(LAST_OUTPUT_MS)]);
    return code;
  } finally {
    killAll();
    STOP_SIGNALS.forEach((signal) => process.off(signal, interrupt));
    process.off("exit", killAll);
  }
}
