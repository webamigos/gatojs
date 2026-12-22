export interface ModuleRequirements {
  key: string;
  requires?: readonly string[];
}

export interface ManifestRequirements {
  name: string;
  requires: readonly string[];
}

export function moduleRequirementProblems(
  modules: readonly ModuleRequirements[],
  manifests: readonly ManifestRequirements[],
): string[] {
  return modules.flatMap(({ key, requires: inModule = [] }) => {
    const manifestPath = `gato/modules/${key}.json`;
    const inManifest =
      manifests.find((manifest) => manifest.name === key)?.requires ?? [];
    return [
      ...inModule
        .filter((required) => !inManifest.includes(required))
        .map(
          (required) =>
            `${key}: module.ts requires ${required}, ${manifestPath} does not`,
        ),
      ...inManifest
        .filter((required) => !inModule.includes(required))
        .map(
          (required) =>
            `${key}: ${manifestPath} requires ${required}, module.ts does not`,
        ),
    ];
  });
}
