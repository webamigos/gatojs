/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawn, type SpawnOptions } from "node:child_process";
import { constants } from "node:os";

export function runChild(
  command: string,
  args: readonly string[],
  options: Pick<SpawnOptions, "env" | "shell"> = {},
): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, stdio: "inherit" });
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    const finish = (exitCode: number) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      resolve(exitCode);
    };
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.once("error", (error) => {
      console.error(`Cannot start ${command}: ${error.message}`);
      finish(1);
    });
    child.once("exit", (code, signal) => {
      finish(code ?? 128 + constants.signals[signal as NodeJS.Signals]);
    });
  });
}
