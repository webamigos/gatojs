import { existsSync } from "node:fs";
import path from "node:path";
import { moduleJobs, moduleSchedules } from "@/server-registry.generated";
import {
  createJobEnqueuer,
  createJobRegistry,
  type JobMap,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import {
  createMemoryJobRuntime,
  type MemoryJobRun,
} from "@/shared/lib/jobs/testing";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

export const jobsInstalled = existsSync(
  path.join(process.cwd(), "src/features/jobs/module.ts"),
);

export async function runAutoSubmit(
  organizationId: string,
  requestId: string,
  actorUserId: string | null = null,
): Promise<readonly MemoryJobRun[]> {
  const registry = createJobRegistry({
    jobs: moduleJobs as unknown as ModuleEntry<JobMap>[],
    schedules: moduleSchedules as unknown as ModuleEntry<ScheduleMap>[],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueue = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  await enqueue(
    { organizationId, actorUserId, serviceMode: false },
    "requests.auto-submit",
    { requestId },
  );
  return runtime.drain();
}
