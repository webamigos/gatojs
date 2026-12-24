import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Outcome = { code: number; stdout: string; stderr: string };

export async function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run(command, args, options);
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

export function envWithoutNpm(
  extra: Record<string, string> = {},
): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(
    ([name]) => !/^npm_/i.test(name),
  );
  return { ...Object.fromEntries(kept), ...extra };
}
