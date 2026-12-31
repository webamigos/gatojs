import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { compareVersions, isVersion } from "../update/version.js";

const execFileAsync = promisify(execFile);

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

async function readTags(source: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("git", [
      "ls-remote",
      "--tags",
      "--refs",
      "--",
      source,
    ]);
    return stdout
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
