import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

export interface ModuleRequirements {
  key: string;
  requires?: readonly string[];
}

async function installedModules(): Promise<ModuleRequirements[]> {
  const features = path.join(process.cwd(), "src/features");
  const names = readdirSync(features).filter((name) =>
    existsSync(path.join(features, name, "module.ts")),
  );
  return Promise.all(
    names.map(async (name) => {
      const loaded = (await import(`../features/${name}/module.ts`)) as {
        default: ModuleRequirements;
      };
      return loaded.default;
    }),
  );
}

export function moduleWithDependents(
  key: string,
  modules: readonly ModuleRequirements[],
): string[] {
  const disabled = new Set([key]);
  let previousSize = 0;
  while (previousSize !== disabled.size) {
    previousSize = disabled.size;
    for (const candidate of modules) {
      if (candidate.requires?.some((required) => disabled.has(required))) {
        disabled.add(candidate.key);
      }
    }
  }
  return [...disabled].sort();
}

export async function configWithModuleDisabled(
  key: string,
): Promise<{ default: GatoConfig }> {
  const keys = moduleWithDependents(key, await installedModules());
  return {
    default: {
      modules: Object.fromEntries(
        keys.map((disabledKey) => [disabledKey, { enabled: false }]),
      ),
    },
  };
}
