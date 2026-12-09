import { compareModuleNames } from "../compare.js";
import type { ModuleManifest } from "../manifest/schema.js";

export function newRequiredModules(input: {
  installed: string[];
  manifests: ModuleManifest[];
  version: string;
}): string[] {
  const byName = new Map(
    input.manifests.map((manifest) => [manifest.name, manifest]),
  );
  const known = new Set(input.installed);
  const pending = [...input.installed].sort(compareModuleNames);
  const added: string[] = [];
  for (const name of pending) {
    const required = [...(byName.get(name)?.requires ?? [])].sort(
      compareModuleNames,
    );
    for (const requiredName of required) {
      if (!byName.has(requiredName)) {
        throw new Error(
          `Module ${name} in GatoJS ${input.version} requires ${requiredName}, which does not exist in that version`,
        );
      }
      if (!known.has(requiredName)) {
        known.add(requiredName);
        added.push(requiredName);
        pending.push(requiredName);
      }
    }
  }
  return added.sort(compareModuleNames);
}

export function installingLines(
  added: string[],
  manifests: ModuleManifest[],
): string[] {
  const sorted = [...manifests].sort((a, b) =>
    compareModuleNames(a.name, b.name),
  );
  return added.map((name) => {
    const requirer = sorted.find((manifest) =>
      manifest.requires.includes(name),
    ) as ModuleManifest;
    return `Installing module ${name} (required by ${requirer.name})`;
  });
}
