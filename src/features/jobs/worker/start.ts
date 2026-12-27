import type { Logger } from "@gatojs/observability";
import type { RegisteredJob } from "@/shared/lib/jobs";
import { DEFAULT_JOBS_CONCURRENCY } from "../env";
import {
  logConcurrencyPlan,
  planWorkerConcurrency,
  type JobSlots,
} from "../runtime/concurrency-plan";

export interface StartedWorker {
  readonly job: string;
  run(): void;
}

export interface WorkerJobsInput {
  jobs: readonly RegisteredJob[];
  concurrency: Readonly<Record<string, number>>;
}

export interface CheckWorkerDeps {
  verifyEnv(): void;
  loadJobs(): readonly RegisteredJob[];
}

export interface StartWorkerDeps extends CheckWorkerDeps {
  poolMax: number;
  defaultConcurrency: number;
  log: Logger;
  checkEviction(): Promise<void>;
  createWorkers(input: WorkerJobsInput): Promise<StartedWorker[]>;
  reconcileSchedules(): Promise<void>;
  startRelay(): Promise<void>;
  installShutdownHandlers(workers: readonly StartedWorker[]): void;
  startHttp(): Promise<void>;
  startHeartbeat?(): Promise<void>;
  isShuttingDown?(): boolean;
}

function requestedConcurrency(
  jobs: readonly RegisteredJob[],
  defaultConcurrency: number,
): Record<string, JobSlots> {
  const isDefaultRaised = defaultConcurrency > DEFAULT_JOBS_CONCURRENCY;
  return Object.fromEntries(
    jobs.map(({ name, definition }) => [
      name,
      {
        concurrency: definition.concurrency ?? defaultConcurrency,
        dbConnections: definition.dbConnections,
        chosen: definition.concurrency !== undefined || isDefaultRaised,
      },
    ]),
  );
}

function effectiveConcurrency(
  deps: StartWorkerDeps,
  jobs: readonly RegisteredJob[],
): Record<string, number> {
  const plan = planWorkerConcurrency({
    poolMax: deps.poolMax,
    jobs: requestedConcurrency(jobs, deps.defaultConcurrency),
  });
  logConcurrencyPlan(plan, deps.log);
  return Object.fromEntries(
    Object.entries(plan.jobs).map(([name, { effective }]) => [name, effective]),
  );
}

export async function checkWorker(deps: CheckWorkerDeps): Promise<void> {
  deps.verifyEnv();
  deps.loadJobs();
}

export async function startWorker(deps: StartWorkerDeps): Promise<void> {
  deps.verifyEnv();
  const jobs = deps.loadJobs();
  await deps.checkEviction();
  const workers = await deps.createWorkers({
    jobs,
    concurrency: effectiveConcurrency(deps, jobs),
  });
  await deps.reconcileSchedules();
  await deps.startRelay();
  deps.installShutdownHandlers(workers);
  if (deps.isShuttingDown?.()) {
    return;
  }
  await deps.startHttp();
  await deps.startHeartbeat?.();
  if (deps.isShuttingDown?.()) {
    return;
  }
  for (const worker of workers) {
    worker.run();
  }
}
