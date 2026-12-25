import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { makeTempDir } from "./helpers.js";

export const SERVER_REGISTRY = "src/server-registry.generated.ts";

export async function projectWithAuthFiles(
  authFiles: Record<string, string>,
): Promise<string> {
  const dir = await makeTempDir("gato-auth-plugins-");
  const modules = Object.fromEntries(
    Object.keys(authFiles).map((name) => [
      name,
      {
        version: "1.0.0",
        manifest: {
          name,
          version: "1.0.0",
          description: name,
          files: [`src/features/${name}/**`],
        },
        files: {},
      },
    ]),
  );
  await writeProjectFile(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["en"],
      modules,
    }),
  );
  for (const [name, source] of Object.entries(authFiles)) {
    await writeProjectFile(dir, `src/features/${name}/auth.ts`, source);
  }
  return dir;
}

export async function writeProjectFile(
  dir: string,
  path: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

export async function readServerRegistry(dir: string): Promise<string> {
  return readFile(join(dir, SERVER_REGISTRY), "utf8");
}
