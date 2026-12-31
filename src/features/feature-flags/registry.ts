import { moduleFlags } from "@/server-registry.generated";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import { FeatureFlagError, type Flag } from "./define-flag";

const entries: readonly ModuleEntry<readonly Flag[]>[] = moduleFlags;

export function registeredFlags(): readonly Flag[] {
  const flags = new Map<string, Flag>();
  for (const { module, value } of entries) {
    for (const flag of value) {
      if (!flag.key.startsWith(`${module}.`)) {
        throw new FeatureFlagError(
          `a flag of ${module} must have a key that starts with "${module}.": ${flag.key}`,
        );
      }
      if (flags.has(flag.key)) {
        throw new FeatureFlagError(`two flags have the key ${flag.key}`);
      }
      flags.set(flag.key, flag);
    }
  }
  return [...flags.values()];
}

export function flagsByKey(): readonly Flag[] {
  return registeredFlags().toSorted((a, b) => a.key.localeCompare(b.key));
}

export function isFlagInCode(key: string): boolean {
  return registeredFlags().some((flag) => flag.key === key);
}
