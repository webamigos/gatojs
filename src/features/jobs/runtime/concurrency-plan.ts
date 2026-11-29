import type { Logger } from "@gatojs/observability";
import { logger } from "@/shared/lib/logger";

export const RESERVED_POOL_CONNECTIONS = 2;

export interface WorkerConcurrencyPlan {
  budget: number;
  totalRequested: number;
  totalEffective: number;
  clamped: boolean;
  budgetBelowQueueCount: boolean;
  jobs: Record<string, { requested: number; effective: number }>;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function planWorkerConcurrency(input: {
  poolMax: number;
  jobs: Readonly<Record<string, number>>;
}): WorkerConcurrencyPlan {
  const budget = input.poolMax - RESERVED_POOL_CONNECTIONS;
  const requests = Object.entries(input.jobs);
  const totalRequested = sum(requests.map(([, requested]) => requested));
  const clamped = totalRequested > budget;
  const effectiveFor = (requested: number): number =>
    clamped
      ? Math.max(1, Math.floor((requested * budget) / totalRequested))
      : requested;
  const jobs = Object.fromEntries(
    requests.map(([name, requested]) => [
      name,
      { requested, effective: effectiveFor(requested) },
    ]),
  );
  return {
    budget,
    totalRequested,
    totalEffective: sum(Object.values(jobs).map((job) => job.effective)),
    clamped,
    budgetBelowQueueCount: requests.length > budget,
    jobs,
  };
}

export function logConcurrencyPlan(
  plan: WorkerConcurrencyPlan,
  log: Logger = logger,
): void {
  log.info("worker concurrency plan", { plan });
  if (plan.clamped) {
    log.warn("worker concurrency clamped to the database pool", {
      budget: plan.budget,
      totalRequested: plan.totalRequested,
    });
  }
  if (plan.budgetBelowQueueCount) {
    log.error(
      "JOBS_DB_POOL_MAX is too small for the number of job queues; raise JOBS_DB_POOL_MAX",
      { budget: plan.budget, queues: Object.keys(plan.jobs).length },
    );
  }
}
