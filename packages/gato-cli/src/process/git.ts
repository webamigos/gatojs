import { spawn } from "node:child_process";

export type GitRunner = (
  args: string[],
  cwd: string,
) => Promise<{ exitCode: number; stdout: string }>;

const COMMAND_NOT_FOUND = 127;

export const execGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    const child = spawn("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", () => {
      resolve({ exitCode: COMMAND_NOT_FOUND, stdout: "" });
    });
    child.on("close", (code) => {
      resolve({
        exitCode: code ?? 1,
        stdout: Buffer.concat(chunks).toString("utf8"),
      });
    });
  });

export type RepositoryLocation = { root: string; prefix: string };

export async function repositoryLocation(
  dir: string,
  runGit: GitRunner,
): Promise<RepositoryLocation | null> {
  const { exitCode, stdout } = await runGit(
    ["rev-parse", "--show-toplevel", "--show-prefix"],
    dir,
  );
  if (exitCode !== 0) {
    return null;
  }
  const [root = "", prefix = ""] = stdout.split("\n");
  if (root === "") {
    return null;
  }
  return { root, prefix: prefix.replace(/\/$/, "") };
}
