import type { GatoScheduleOverride } from "@/shared/lib/modules/gato-config";
import { mailJobs, mailRuntime } from "./digest-registry-fixture";
import { waitingConfig } from "./waiting-access-fixture";
import { waitingRegistry } from "./waiting-registry-fixture";

export interface ProjectState {
  hasJobRuntime: boolean;
  schedule: GatoScheduleOverride | null | undefined;
}

const DIGEST = "workflows.waiting-digest-daily";

export function projectConfig({ schedule }: ProjectState) {
  return {
    ...waitingConfig,
    ...(schedule !== undefined && {
      modules: { workflows: { schedules: { [DIGEST]: schedule } } },
    }),
  };
}

export async function switchRegistry(state: ProjectState) {
  const [{ jobs, schedules }, { events }] = await Promise.all([
    import("../jobs"),
    import("../events"),
  ]);
  return {
    ...waitingRegistry(),
    gatoConfig: projectConfig(state),
    moduleEvents: [{ module: "workflows", value: events }],
    moduleSubscribers: [],
    moduleJobs: [mailJobs, { module: "workflows", value: jobs }],
    moduleSchedules: [{ module: "workflows", value: schedules }],
    jobRuntimes: state.hasJobRuntime ? [mailRuntime] : [],
  };
}
