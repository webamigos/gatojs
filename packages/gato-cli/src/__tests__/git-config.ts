import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { vi } from "vitest";
import { makeTempDir } from "./helpers.js";

export const GLOBAL_HOOKS_CONFIG = "[core]\n\thooksPath = /home/me/hooks\n";

export async function isolateGitConfig(globalConfig = ""): Promise<void> {
  const file = join(await makeTempDir("gato-git-config-"), "gitconfig");
  await writeFile(file, globalConfig);
  vi.stubEnv("GIT_CONFIG_GLOBAL", file);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
}
