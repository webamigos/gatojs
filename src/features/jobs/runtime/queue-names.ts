import type { JobsEnv } from "../env";

export function queueNameFor(job: string): string {
  return job;
}

export function jobsPrefix(env: Pick<JobsEnv, "JOBS_PREFIX">): string {
  return env.JOBS_PREFIX;
}
