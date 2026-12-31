import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { compareVersions, isVersion } from "../update/version.js";

const TAG_REF_PREFIX = "refs/tags/";
const VERSION_TAG_PREFIX = "v";

export function latestStableVersion(tags: readonly string[]): string | null {
  const versions = tags
    .filter((tag) => tag.startsWith(VERSION_TAG_PREFIX))
    .map((tag) => tag.slice(VERSION_TAG_PREFIX.length))
    .filter((version) => isVersion(version) && !version.includes("-"))
    .sort(compareVersions);
  return versions.at(-1) ?? null;
}

// WHY: like the clone, git keeps the terminal for prompts and errors and runs outside the project,
// whose own git config must not change the address or the credentials.
function gitOutput(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd: tmpdir(),
      stdio: ["inherit", "pipe", "inherit"],
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(output);
        return;
      }
      reject(new Error(`git ${args.join(" ")} exited with code ${code}`));
    });
  });
}

async function readTags(source: string): Promise<string[]> {
  try {
    const output = await gitOutput([
      "ls-remote",
      "--tags",
      "--refs",
      "--",
      source,
    ]);
    return output
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.split("\t")[1].slice(TAG_REF_PREFIX.length));
  } catch (error) {
    throw new Error(
      `Could not read GatoJS versions from ${source}. Check access (gh auth status) or pass --source <path>`,
      { cause: error },
    );
  }
}

export async function readLatestVersion(source: string): Promise<string> {
  const version = latestStableVersion(await readTags(source));
  if (version === null) {
    throw new Error(`No stable GatoJS version found in ${source}`);
  }
  return version;
}
