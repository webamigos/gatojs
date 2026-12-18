import * as realFs from "node:fs/promises";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { makeTempDir } from "../../__tests__/helpers.js";
import type { ScaffoldFs } from "../apply.js";

export const NOTES_MODULE_SOURCE = 'export default { key: "notes" };\n';

export const FIXTURE_STATE = {
  gatoVersion: "0.119.0",
  gatoRepo: "https://github.com/webamigos/gatojs.git",
  gatoFormat: 21,
  project: { name: "Notes App", slug: "notes-app" },
  locales: ["pl", "en"],
  defaultLocale: "pl",
  modules: {
    "api-keys": {
      version: "0.3.0",
      manifest: {
        name: "api-keys",
        version: "0.3.0",
        description: "API keys",
        files: ["src/features/api-keys/**"],
      },
      files: {
        "src/features/api-keys/module.ts":
          "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
    },
    core: {
      version: "0.74.0",
      manifest: {
        name: "core",
        version: "0.74.0",
        description: "Core",
        files: ["src/features/dashboard/**", "src/app/**"],
      },
      files: {
        "src/features/dashboard/module.ts":
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    },
  },
  projectModules: {
    notes: {
      manifest: {
        name: "notes",
        version: "0.1.0",
        description: "Notes",
        files: ["src/features/notes/**"],
      },
    },
  },
  ejected: {},
};

export async function writeProjectFile(
  projectDir: string,
  path: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(join(projectDir, path)), { recursive: true });
  await writeFile(join(projectDir, path), content);
}

export async function makeFixtureProject(): Promise<string> {
  const projectDir = await makeTempDir("gato-scaffold-");
  await writeProjectFile(
    projectDir,
    ".gato/state.json",
    `${JSON.stringify(FIXTURE_STATE, null, 2)}\n`,
  );
  await writeProjectFile(
    projectDir,
    "src/features/notes/module.ts",
    NOTES_MODULE_SOURCE,
  );
  return projectDir;
}

function endsWithPath(path: unknown, relative: string): boolean {
  return String(path).endsWith(relative.split("/").join(sep));
}

export function fsFailingWriteOf(
  relative: string,
  options: { failingRm?: boolean; once?: boolean } = {},
): ScaffoldFs {
  let failures = 0;
  const writeFile = (async (...args: Parameters<typeof realFs.writeFile>) => {
    const shouldFail = options.once !== true || failures === 0;
    if (endsWithPath(args[0], relative) && shouldFail) {
      failures += 1;
      throw Object.assign(new Error("no space left on device"), {
        code: "ENOSPC",
      });
    }
    return realFs.writeFile(...args);
  }) as ScaffoldFs["writeFile"];
  const rm = (async (...args: Parameters<typeof realFs.rm>) => {
    if (options.failingRm === true) {
      throw Object.assign(new Error("operation not permitted"), {
        code: "EPERM",
      });
    }
    return realFs.rm(...args);
  }) as ScaffoldFs["rm"];
  return {
    readFile: realFs.readFile,
    writeFile,
    mkdir: realFs.mkdir,
    rm,
  } as ScaffoldFs;
}
