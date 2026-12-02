import { execFile } from "node:child_process";
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { makeTempDir } from "./helpers.js";

const run = promisify(execFile);
const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

export const LEGACY_GITIGNORE = "node_modules\n.gato/\n.env\n";
export const PHASE_CONTENT = "implement\n";

export async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", dir, ...args]);
  return stdout;
}

async function initRepository(dir: string): Promise<void> {
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.name", "Test"]);
  await git(dir, ["config", "user.email", "test@example.com"]);
  await git(dir, ["config", "core.excludesFile", "/dev/null"]);
}

export async function commitAll(dir: string, message: string): Promise<void> {
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "--no-verify", "-m", message]);
}

async function tagVersion(dir: string, version: string): Promise<void> {
  await git(dir, ["tag", "-a", `v${version}`, "-m", version]);
}

export async function makeMigrationSource(): Promise<string> {
  const dir = await makeTempDir("gato-migration-source-");
  await cp(join(fixturesDir, "migration-v1"), dir, { recursive: true });
  await initRepository(dir);
  await commitAll(dir, "v1.0.0");
  await tagVersion(dir, "1.0.0");
  for (const entry of await readdir(dir)) {
    if (entry !== ".git") {
      await rm(join(dir, entry), { recursive: true, force: true });
    }
  }
  await cp(join(fixturesDir, "migration-v2"), dir, { recursive: true });
  await commitAll(dir, "v2.0.0");
  await tagVersion(dir, "2.0.0");
  return dir;
}

export async function checkoutVersion(
  source: string,
  version: string,
): Promise<string> {
  const target = join(await makeTempDir("gato-migration-tag-"), "source");
  await run("git", ["clone", "-q", "--branch", `v${version}`, source, target]);
  return target;
}

export async function makeLegacyProject(
  edit: (dir: string) => Promise<void> = async () => {},
): Promise<string> {
  const dir = join(await makeTempDir("gato-migration-project-"), "acme");
  await cp(join(fixturesDir, "migration-project-v1"), dir, {
    recursive: true,
  });
  await writeFile(join(dir, ".gitignore"), LEGACY_GITIGNORE);
  await edit(dir);
  await initRepository(dir);
  await commitAll(dir, "initial");
  await mkdir(join(dir, ".gato"), { recursive: true });
  await writeFile(join(dir, ".gato/phase"), PHASE_CONTENT);
  return dir;
}
