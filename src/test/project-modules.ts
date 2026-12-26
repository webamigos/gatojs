import { readFileSync } from "node:fs";
import path from "node:path";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

function projectModuleKeys(directory: string): string[] {
  const state = JSON.parse(
    readFileSync(path.join(directory, ".gato/state.json"), "utf8"),
  ) as { projectModules?: Record<string, unknown> };
  return Object.keys(state.projectModules ?? {});
}

export function withProjectModulesDisabled(
  { default: config }: { default: GatoConfig },
  directory: string = process.cwd(),
): { default: GatoConfig } {
  const disabled = Object.fromEntries(
    projectModuleKeys(directory).map((key) => [
      key,
      { ...config.modules?.[key], enabled: false },
    ]),
  );
  return {
    default: { ...config, modules: { ...config.modules, ...disabled } },
  };
}
