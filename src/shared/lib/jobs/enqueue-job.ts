import {
  gatoConfig,
  jobRuntimes,
  moduleJobs,
  moduleSchedules,
} from "@/server-registry.generated";
import { createJobEnqueuer, type EnqueueJob } from "./enqueue";
import { createJobRegistry, type JobRegistry } from "./registry";
import type { JobRuntime } from "./runtime";

let registry: JobRegistry | undefined;

function serverJobRegistry(): JobRegistry {
  registry ??= createJobRegistry({
    jobs: moduleJobs,
    schedules: moduleSchedules,
    config: gatoConfig,
  });
  return registry;
}

function serverJobRuntimes(): readonly JobRuntime[] {
  return jobRuntimes.map((entry: { value: JobRuntime }) => entry.value);
}

export const enqueueJob: EnqueueJob = createJobEnqueuer({
  registry: serverJobRegistry,
  runtimes: serverJobRuntimes,
});
