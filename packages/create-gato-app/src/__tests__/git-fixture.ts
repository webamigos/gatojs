import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SpawnResult } from "../source-download.js";

const COMMAND_NOT_FOUND = 127;

// WHY: only PATH is taken from the shell, so a GIT_DIR set by a git hook or the user's config
// (excludesFile, commit.gpgSign) cannot change a result.
const ISOLATED_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

export function isolatedGit(
  args: string[],
  cwd: string | undefined,
): Promise<SpawnResult> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, env: ISOLATED_ENV },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
          return;
        }
        const code =
          typeof error.code === "number" ? error.code : COMMAND_NOT_FOUND;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

export async function gitOutput(args: string[], cwd: string): Promise<string> {
  const result = await isolatedGit(args, cwd);
  if (result.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

export async function createRepository(
  dir: string,
  files: Record<string, string> = {},
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await gitOutput(["init", "-q", "-b", "main"], dir);
  await writeFile(join(dir, "README.md"), "existing repository\n");
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(dir, path), content);
  }
  await gitOutput(["add", "-A"], dir);
  await gitOutput(["commit", "-q", "-m", "existing commit"], dir);
}

export async function createClone(
  dir: string,
  origin: string,
  files: Record<string, string>,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await gitOutput(["init", "-q", "-b", "trunk"], dir);
  await gitOutput(["config", "user.name", "Test"], dir);
  await gitOutput(["config", "user.email", "test@example.com"], dir);
  await gitOutput(["remote", "add", "origin", origin], dir);
  if (Object.keys(files).length === 0) {
    return;
  }
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(dir, path), content);
  }
  await gitOutput(["add", "-A"], dir);
  await gitOutput(["commit", "-q", "-m", "Initial commit"], dir);
}
