import { compareCodePoint } from "../compare.js";
import { featureNameFromGlob } from "../manifest/feature-glob.js";
import type { GatoState } from "../manifest/schema.js";
import { registeredModuleEntries } from "../manifest/state.js";

export type RegisteredFeature = {
  name: string;
  version: string;
  moduleKey: string;
  moduleFile: string;
  isModuleFileOwnedByProject: boolean;
};

export function registeredFeatures(state: GatoState): RegisteredFeature[] {
  const features = new Map<string, RegisteredFeature>();
  for (const { key, manifest, isProjectModule } of registeredModuleEntries(
    state,
  )) {
    const names = manifest.files
      .map(featureNameFromGlob)
      .filter((name) => name !== undefined)
      .sort(compareCodePoint);
    for (const name of names) {
      if (!features.has(name)) {
        const moduleFile = `src/features/${name}/module.ts`;
        features.set(name, {
          name,
          version: manifest.version,
          moduleKey: key,
          moduleFile,
          isModuleFileOwnedByProject:
            isProjectModule || state.ejected[moduleFile] !== undefined,
        });
      }
    }
  }
  return [...features.values()];
}
