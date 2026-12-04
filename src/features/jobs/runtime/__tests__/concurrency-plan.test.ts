// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import type { Logger } from "@gatojs/observability";
import { describe, expect, it } from "vitest";
import {
  logConcurrencyPlan,
  planWorkerConcurrency,
  RESERVED_POOL_CONNECTIONS,
  type WorkerConcurrencyPlan,
} from "../concurrency-plan";

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown> | undefined;
}

function recordingLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const method =
    (level: LogLevel) =>
    (message: string, attributes?: Record<string, unknown>) => {
      entries.push({ level, message, attributes });
    };
  return {
    entries,
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
  };
}

describe("planWorkerConcurrency", () => {
  it("reserves two pool connections", () => {
    expect(RESERVED_POOL_CONNECTIONS).toBe(2);
  });

  it("clamps proportionally with a floor of 1 when the requests exceed the budget", () => {
    expect(
      planWorkerConcurrency({ poolMax: 5, jobs: { a: 5, b: 5, c: 1 } }),
    ).toStrictEqual({
      budget: 3,
      totalRequested: 11,
      totalEffective: 3,
      clamped: true,
      budgetBelowQueueCount: false,
      jobs: {
        a: { requested: 5, effective: 1 },
        b: { requested: 5, effective: 1 },
        c: { requested: 1, effective: 1 },
      },
    });
  });

  it("keeps every request when the sum fits the budget", () => {
    expect(
      planWorkerConcurrency({ poolMax: 10, jobs: { a: 3, b: 2 } }),
    ).toStrictEqual({
      budget: 8,
      totalRequested: 5,
      totalEffective: 5,
      clamped: false,
      budgetBelowQueueCount: false,
      jobs: {
        a: { requested: 3, effective: 3 },
        b: { requested: 2, effective: 2 },
      },
    });
  });

  it("keeps every request when the sum equals the budget", () => {
    expect(
      planWorkerConcurrency({ poolMax: 7, jobs: { a: 3, b: 2 } }),
    ).toStrictEqual({
      budget: 5,
      totalRequested: 5,
      totalEffective: 5,
      clamped: false,
      budgetBelowQueueCount: false,
      jobs: {
        a: { requested: 3, effective: 3 },
        b: { requested: 2, effective: 2 },
      },
    });
  });

  it("flags a budget below the number of queues", () => {
    expect(
      planWorkerConcurrency({ poolMax: 3, jobs: { a: 4, b: 4 } }),
    ).toStrictEqual({
      budget: 1,
      totalRequested: 8,
      totalEffective: 2,
      clamped: true,
      budgetBelowQueueCount: true,
      jobs: {
        a: { requested: 4, effective: 1 },
        b: { requested: 4, effective: 1 },
      },
    });
  });

  it("does not flag a budget equal to the number of queues", () => {
    expect(
      planWorkerConcurrency({ poolMax: 4, jobs: { a: 1, b: 1 } }),
    ).toStrictEqual({
      budget: 2,
      totalRequested: 2,
      totalEffective: 2,
      clamped: false,
      budgetBelowQueueCount: false,
      jobs: {
        a: { requested: 1, effective: 1 },
        b: { requested: 1, effective: 1 },
      },
    });
  });

  it("rounds proportional shares down", () => {
    expect(
      planWorkerConcurrency({ poolMax: 12, jobs: { a: 10, b: 5, c: 5 } }),
    ).toStrictEqual({
      budget: 10,
      totalRequested: 20,
      totalEffective: 9,
      clamped: true,
      budgetBelowQueueCount: false,
      jobs: {
        a: { requested: 10, effective: 5 },
        b: { requested: 5, effective: 2 },
        c: { requested: 5, effective: 2 },
      },
    });
  });

  it("gives every job at least 1 when the budget is zero", () => {
    expect(planWorkerConcurrency({ poolMax: 2, jobs: { a: 1 } })).toStrictEqual(
      {
        budget: 0,
        totalRequested: 1,
        totalEffective: 1,
        clamped: true,
        budgetBelowQueueCount: true,
        jobs: { a: { requested: 1, effective: 1 } },
      },
    );
  });

  it("plans nothing for no jobs", () => {
    expect(planWorkerConcurrency({ poolMax: 10, jobs: {} })).toStrictEqual({
      budget: 8,
      totalRequested: 0,
      totalEffective: 0,
      clamped: false,
      budgetBelowQueueCount: false,
      jobs: {},
    });
  });

  test.prop([
    fc.integer({ min: 2, max: 60 }),
    fc.dictionary(
      fc.stringMatching(/^job-[a-z]{1,5}$/),
      fc.integer({ min: 1, max: 40 }),
      { maxKeys: 10 },
    ),
  ])(
    "gives every job an effective concurrency of at least 1 and at most its request, unchanged when not clamped",
    (poolMax, jobs) => {
      const plan = planWorkerConcurrency({ poolMax, jobs });

      expect(Object.keys(plan.jobs).sort()).toStrictEqual(
        Object.keys(jobs).sort(),
      );
      for (const [name, entry] of Object.entries(plan.jobs)) {
        expect(entry.requested).toBe(jobs[name]);
        expect(entry.effective).toBeGreaterThanOrEqual(1);
        expect(entry.effective).toBeLessThanOrEqual(entry.requested);
        expect(Number.isInteger(entry.effective)).toBe(true);
        if (!plan.clamped) {
          expect(entry.effective).toBe(entry.requested);
        }
      }
      expect(plan.budget).toBe(poolMax - 2);
      expect(plan.clamped).toBe(plan.totalRequested > plan.budget);
      expect(plan.budgetBelowQueueCount).toBe(
        Object.keys(jobs).length > plan.budget,
      );
    },
  );
});

describe("logConcurrencyPlan", () => {
  const withinBudget: WorkerConcurrencyPlan = {
    budget: 8,
    totalRequested: 5,
    totalEffective: 5,
    clamped: false,
    budgetBelowQueueCount: false,
    jobs: {
      a: { requested: 3, effective: 3 },
      b: { requested: 2, effective: 2 },
    },
  };

  it("logs the plan at info only when nothing was clamped", () => {
    const log = recordingLogger();

    logConcurrencyPlan(withinBudget, log);

    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([["info", "worker concurrency plan"]]);
    expect(JSON.stringify(log.entries[0]?.attributes)).toContain('"budget":8');
  });

  it("adds a warning when the plan was clamped", () => {
    const log = recordingLogger();

    logConcurrencyPlan(
      {
        budget: 3,
        totalRequested: 11,
        totalEffective: 3,
        clamped: true,
        budgetBelowQueueCount: false,
        jobs: {
          a: { requested: 5, effective: 1 },
          b: { requested: 5, effective: 1 },
          c: { requested: 1, effective: 1 },
        },
      },
      log,
    );

    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([
      ["info", "worker concurrency plan"],
      ["warn", "worker concurrency clamped to the database pool"],
    ]);
  });

  it("adds an error naming JOBS_DB_POOL_MAX when the budget is below the queue count", () => {
    const log = recordingLogger();

    logConcurrencyPlan(
      {
        budget: 1,
        totalRequested: 8,
        totalEffective: 2,
        clamped: true,
        budgetBelowQueueCount: true,
        jobs: {
          a: { requested: 4, effective: 1 },
          b: { requested: 4, effective: 1 },
        },
      },
      log,
    );

    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([
      ["info", "worker concurrency plan"],
      ["warn", "worker concurrency clamped to the database pool"],
      [
        "error",
        "JOBS_DB_POOL_MAX is too small for the number of job queues; raise JOBS_DB_POOL_MAX",
      ],
    ]);
  });
});

describe("planWorkerConcurrency for the seven queues of the built-in jobs modules", () => {
  const sevenJobs = {
    a: 5,
    b: 5,
    c: 5,
    d: 5,
    e: 5,
    f: 5,
    g: 5,
  };

  it("fits the seven queues into the default pool of 10", () => {
    const plan = planWorkerConcurrency({ poolMax: 10, jobs: sevenJobs });

    expect(plan).toMatchObject({
      budget: 8,
      budgetBelowQueueCount: false,
      clamped: true,
      totalRequested: 35,
    });
  });

  it("falls below the queue count with the former pool of 5", () => {
    const plan = planWorkerConcurrency({ poolMax: 5, jobs: sevenJobs });

    expect(plan.budgetBelowQueueCount).toBe(true);
  });
});
