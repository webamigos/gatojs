import type { Queue } from "bullmq";
import type { JobsEnv } from "../../env";

export interface WorkerDashboardOptions {
  user: string;
  password: string;
  readOnly: boolean;
  queues: () => readonly Queue[];
}

export function dashboardOptionsFrom(
  env: Pick<
    JobsEnv,
    | "JOBS_DASHBOARD_USER"
    | "JOBS_DASHBOARD_PASSWORD"
    | "JOBS_DASHBOARD_READ_ONLY"
  >,
  queues: () => readonly Queue[],
): WorkerDashboardOptions | undefined {
  const user = env.JOBS_DASHBOARD_USER;
  const password = env.JOBS_DASHBOARD_PASSWORD;
  if (user === undefined || user === "") {
    return undefined;
  }
  if (password === undefined || password === "") {
    return undefined;
  }
  return { user, password, readOnly: env.JOBS_DASHBOARD_READ_ONLY, queues };
}
