import { readAssembledFile } from "../assemble/copy.js";
import {
  projectPackageJson,
  withoutRepositoryScripts,
} from "../assemble/package-json.js";
import type { ProjectNames } from "../assemble/project-names.js";
import { moduleFiles } from "../assemble/resolve-modules.js";
import { compareModuleNames } from "../compare.js";
import { assemblableFiles } from "../source/files.js";
import { readSourceConfig } from "../source/config.js";
import { readSourceManifests } from "../source/config.js";
import type { SourceConfig } from "../source/config.js";
import type { ModuleManifest } from "../manifest/schema.js";

export type KitFile = { content: Buffer; mode: number };

export type SourceSnapshot = {
  version: string;
  config: SourceConfig;
  manifests: ModuleManifest[];
  files: Map<string, KitFile>;
};

const PACKAGE_JSON = "package.json";
const PACKAGE_LOCK = "package-lock.json";

function selectManifests(
  modules: string[],
  available: ModuleManifest[],
  version: string,
): ModuleManifest[] {
  const byName = new Map(
    available.map((manifest) => [manifest.name, manifest]),
  );
  return [...new Set(modules)].sort(compareModuleNames).map((name) => {
    const manifest = byName.get(name);
    if (!manifest) {
      throw new Error(`Module ${name} does not exist in GatoJS ${version}`);
    }
    return manifest;
  });
}

export async function readSourceSnapshot(
  kitDir: string,
  modules: string[],
  names: ProjectNames,
): Promise<SourceSnapshot> {
  const config = await readSourceConfig(kitDir);
  const manifests = selectManifests(
    modules,
    await readSourceManifests(kitDir),
    config.version,
  );
  const available = await assemblableFiles(kitDir, config);
  const files = new Map<string, KitFile>();
  for (const manifest of manifests) {
    for (const file of moduleFiles(manifest, available)) {
      if (file !== PACKAGE_LOCK) {
        files.set(
          file,
          await readAssembledFile({ kitDir, file, config, names }),
        );
      }
    }
  }
  const packageJson = files.get(PACKAGE_JSON);
  if (packageJson) {
    files.set(PACKAGE_JSON, {
      content: Buffer.from(
        projectPackageJson(
          withoutRepositoryScripts(
            packageJson.content.toString("utf8"),
            config.gatoOnly,
          ),
          manifests,
          names,
        ),
      ),
      mode: packageJson.mode,
    });
  }
  return { version: config.version, config, manifests, files };
}
