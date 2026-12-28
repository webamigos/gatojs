import { refuseInImport } from "@/shared/lib/import/import-side-effect-error";
import { createJobEnqueuer, type EnqueueJob } from "./enqueue";
import { createJobRegistry, type JobRegistry } from "./registry";
import type { JobRuntime } from "./runtime";

type ServerJobs = { registry: JobRegistry; runtimes: readonly JobRuntime[] };

let registry: JobRegistry | undefined;

async function serverJobs(): Promise<ServerJobs> {
  // WHY: module job files import this library; a static import of the registry would
  // evaluate it while such a file is still loading and capture its jobs as undefined.
  const server = await import("@/server-registry.generated");
  registry ??= createJobRegistry({
    jobs: server.moduleJobs,
    schedules: server.moduleSchedules,
    config: server.gatoConfig,
  });
  return { registry, runtimes: server.jobRuntimes };
}

export const enqueueJob: EnqueueJob = async (
  origin,
  name,
  payload,
  options,
) => {
  refuseInImport("enqueueJob");
  const { registry: jobRegistry, runtimes } = await serverJobs();
  const enqueue = createJobEnqueuer({
    registry: () => jobRegistry,
    runtimes: () => runtimes,
  });
  return enqueue(origin, name, payload, options);
};
