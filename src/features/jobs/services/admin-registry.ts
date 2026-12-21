import {
  gatoConfig,
  modules,
  moduleJobs,
  moduleSchedules,
  moduleSubscribers,
} from "@/server-registry.generated";
import { declaredEventScope } from "@/shared/lib/events/emit-event";
import { createJobRegistry, type JobRegistry } from "@/shared/lib/jobs";
import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";
import { DEFAULT_TIMEZONE } from "@/shared/lib/timezone";

export interface AdminJobRegistry {
  registry: JobRegistry;
  enabledModules: string[];
  jobNames: string[];
  appTimezone: string;
}

export function adminJobRegistry(): AdminJobRegistry {
  const enabledJobs = enabledModuleEntries(moduleJobs, gatoConfig);
  const registry = createJobRegistry({
    jobs: enabledJobs,
    schedules: enabledModuleEntries(moduleSchedules, gatoConfig),
    subscribers: moduleSubscribers,
    eventScope: declaredEventScope,
    config: gatoConfig,
  });
  const enabledModules = enabledModuleEntries(
    modules.map((moduleDef) => ({ module: moduleDef.key, value: null })),
    gatoConfig,
  ).map((entry) => entry.module);
  return {
    registry,
    enabledModules,
    jobNames: enabledJobs.flatMap((entry) => Object.keys(entry.value)),
    appTimezone: gatoConfig.timezone ?? DEFAULT_TIMEZONE,
  };
}
