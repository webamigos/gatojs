import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";
import { DEFAULT_TIMEZONE } from "@/shared/lib/timezone";
import { createJobRegistry } from "@/shared/lib/jobs";
import { runOrganizationSchedulesTick } from "./organization-schedules";

export async function tickOrganizationSchedules(now: Date): Promise<void> {
  // WHY: the server registry imports jobs.ts, so it is loaded lazily to keep the import cycle out.
  const registryModule = await import("@/server-registry.generated");
  const { enqueueJob } = await import("@/shared/lib/jobs/enqueue-job");
  const { declaredEventScope } = await import("@/shared/lib/events/emit-event");
  const {
    gatoConfig,
    modules,
    moduleJobs,
    moduleSchedules,
    moduleSubscribers,
  } = registryModule;
  const registry = createJobRegistry({
    jobs: enabledModuleEntries(moduleJobs, gatoConfig),
    schedules: enabledModuleEntries(moduleSchedules, gatoConfig),
    subscribers: moduleSubscribers,
    eventScope: declaredEventScope,
    config: gatoConfig,
  });
  const enabledModules = enabledModuleEntries(
    modules.map((moduleDef) => ({ module: moduleDef.key, value: null })),
    gatoConfig,
  ).map((entry) => entry.module);
  await runOrganizationSchedulesTick({
    schedules: registry.effectiveSchedules(enabledModules),
    now,
    appTimezone: gatoConfig.timezone ?? DEFAULT_TIMEZONE,
    enqueue: enqueueJob,
  });
}
