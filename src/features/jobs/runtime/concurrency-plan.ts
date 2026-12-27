import type { Logger } from "@gatojs/observability";
import { logger } from "@/shared/lib/logger";

export const RESERVED_POOL_CONNECTIONS = 2;

export type JobSlots =
  number | { concurrency: number; dbConnections?: number; chosen?: boolean };

// WHY: the totals count database connections, because they are compared with the pool budget.
export interface WorkerConcurrencyPlan {
  budget: number;
  totalRequested: number;
  totalEffective: number;
  clamped: boolean;
  budgetBelowQueueCount: boolean;
  cutJobs: string[];
  jobs: Record<string, { requested: number; effective: number }>;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

interface SlotRequest {
  name: string;
  requested: number;
  dbConnections: number | undefined;
  chosen: boolean;
}

function slotRequest([name, slots]: [string, JobSlots]): SlotRequest {
  return typeof slots === "number"
    ? { name, requested: slots, dbConnections: undefined, chosen: false }
    : {
        name,
        requested: slots.concurrency,
        dbConnections: slots.dbConnections,
        chosen: slots.chosen ?? false,
      };
}

export function planWorkerConcurrency(input: {
  poolMax: number;
  jobs: Readonly<Record<string, JobSlots>>;
}): WorkerConcurrencyPlan {
  const budget = input.poolMax - RESERVED_POOL_CONNECTIONS;
  const requests = Object.entries(input.jobs).map(slotRequest);
  const declared = sum(requests.map((job) => job.dbConnections ?? 0));
  const totalRequested = sum(
    requests.map((job) => job.dbConnections ?? job.requested),
  );
  const clamped = totalRequested > budget;
  const sharedBudget = budget - declared;
  const sharedRequested = totalRequested - declared;
  const effectiveFor = ({ requested, dbConnections }: SlotRequest): number =>
    clamped && dbConnections === undefined
      ? Math.max(1, Math.floor((requested * sharedBudget) / sharedRequested))
      : requested;
  const planned = requests.map((job) => ({
    ...job,
    effective: effectiveFor(job),
  }));
  return {
    budget,
    totalRequested,
    totalEffective: sum(
      planned.map((job) => job.dbConnections ?? job.effective),
    ),
    clamped,
    budgetBelowQueueCount: requests.length > budget,
    cutJobs: planned
      .filter((job) => job.chosen && job.effective < job.requested)
      .map((job) => job.name),
    jobs: Object.fromEntries(
      planned.map(({ name, requested, effective }) => [
        name,
        { requested, effective },
      ]),
    ),
  };
}

export function logConcurrencyPlan(
  plan: WorkerConcurrencyPlan,
  log: Logger = logger,
): void {
  log.info("worker concurrency plan", { plan });
  if (plan.cutJobs.length > 0) {
    log.warn("worker concurrency clamped to the database pool", {
      budget: plan.budget,
      totalRequested: plan.totalRequested,
      jobs: plan.cutJobs,
    });
  }
  if (plan.budgetBelowQueueCount) {
    log.error(
      "JOBS_DB_POOL_MAX is too small for the number of job queues; raise JOBS_DB_POOL_MAX",
      { budget: plan.budget, queues: Object.keys(plan.jobs).length },
    );
  }
}
