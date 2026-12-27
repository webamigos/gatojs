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
      cutJobs: [],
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
      cutJobs: [],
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
      cutJobs: [],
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
      cutJobs: [],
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
      cutJobs: [],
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
      cutJobs: [],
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
        cutJobs: [],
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
      cutJobs: [],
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
    cutJobs: [],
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

  const clampedDefaults: WorkerConcurrencyPlan = {
    budget: 3,
    totalRequested: 11,
    totalEffective: 3,
    clamped: true,
    budgetBelowQueueCount: false,
    cutJobs: [],
    jobs: {
      a: { requested: 5, effective: 1 },
      b: { requested: 5, effective: 1 },
      c: { requested: 1, effective: 1 },
    },
  };

  it("does not warn when the pool cut only numbers that nobody chose", () => {
    const log = recordingLogger();

    logConcurrencyPlan(clampedDefaults, log);

    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([["info", "worker concurrency plan"]]);
    expect(log.entries[0]?.attributes).toStrictEqual({ plan: clampedDefaults });
  });

  it("warns once with the names of the jobs whose own number was cut", () => {
    const log = recordingLogger();

    logConcurrencyPlan({ ...clampedDefaults, cutJobs: ["a", "b"] }, log);

    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([
      ["info", "worker concurrency plan"],
      ["warn", "worker concurrency clamped to the database pool"],
    ]);
    expect(log.entries[1]?.attributes).toStrictEqual({
      budget: 3,
      totalRequested: 11,
      jobs: ["a", "b"],
    });
  });

  it.each([
    [[], ["info", "error"]],
    [["a"], ["info", "warn", "error"]],
  ])(
    "adds an error naming JOBS_DB_POOL_MAX when the budget is below the queue count and the cut jobs are %j",
    (cutJobs, levels) => {
      const log = recordingLogger();

      logConcurrencyPlan(
        {
          budget: 1,
          totalRequested: 8,
          totalEffective: 2,
          clamped: true,
          budgetBelowQueueCount: true,
          cutJobs,
          jobs: {
            a: { requested: 4, effective: 1 },
            b: { requested: 4, effective: 1 },
          },
        },
        log,
      );

      expect(log.entries.map((entry) => entry.level)).toStrictEqual(levels);
      expect(log.entries.at(-1)?.message).toBe(
        "JOBS_DB_POOL_MAX is too small for the number of job queues; raise JOBS_DB_POOL_MAX",
      );
    },
  );
});

describe("planWorkerConcurrency names the jobs whose chosen number was cut", () => {
  it("lists only chosen jobs that got less than they asked for", () => {
    const plan = planWorkerConcurrency({
      poolMax: 12,
      jobs: {
        "chosen.cut": { concurrency: 10, chosen: true },
        "chosen.kept": { concurrency: 1, chosen: true },
        "default.cut": { concurrency: 5, chosen: false },
        "unknown.cut": { concurrency: 5 },
        "number.cut": 5,
      },
    });

    expect(plan.jobs).toStrictEqual({
      "chosen.cut": { requested: 10, effective: 3 },
      "chosen.kept": { requested: 1, effective: 1 },
      "default.cut": { requested: 5, effective: 1 },
      "unknown.cut": { requested: 5, effective: 1 },
      "number.cut": { requested: 5, effective: 1 },
    });
    expect(plan.cutJobs).toStrictEqual(["chosen.cut"]);
  });

  it("does not list a chosen job that keeps its slots because it holds few connections", () => {
    const plan = planWorkerConcurrency({
      poolMax: 10,
      jobs: {
        deliver: { concurrency: 20, dbConnections: 2, chosen: true },
        other: { concurrency: 10, chosen: false },
      },
    });

    expect(plan.clamped).toBe(true);
    expect(plan.jobs.deliver).toStrictEqual({ requested: 20, effective: 20 });
    expect(plan.cutJobs).toStrictEqual([]);
  });
});

describe("planWorkerConcurrency with declared database connections", () => {
  const DELIVER = "webhooks.deliver";
  const idle = { concurrency: 10, dbConnections: 2 };

  it("keeps the slots of a job that holds few connections and shares the rest", () => {
    const { budget, jobs } = planWorkerConcurrency({
      poolMax: 10,
      jobs: { [DELIVER]: idle, a: 5, b: 5 },
    });

    expect(budget).toBe(8);
    expect(jobs).toStrictEqual({
      "webhooks.deliver": { requested: 10, effective: 10 },
      a: { requested: 5, effective: 3 },
      b: { requested: 5, effective: 3 },
    });
  });

  it("clamps the same job without the declaration", () => {
    expect(
      planWorkerConcurrency({
        poolMax: 10,
        jobs: { [DELIVER]: 10, a: 5, b: 5 },
      }).jobs,
    ).toStrictEqual({
      "webhooks.deliver": { requested: 10, effective: 4 },
      a: { requested: 5, effective: 2 },
      b: { requested: 5, effective: 2 },
    });
  });

  it("clamps nobody when the counted connections fit the pool", () => {
    const { clamped, jobs } = planWorkerConcurrency({
      poolMax: 14,
      jobs: { [DELIVER]: idle, a: 5, b: 5 },
    });

    expect(clamped).toBe(false);
    expect(jobs).toStrictEqual({
      "webhooks.deliver": { requested: 10, effective: 10 },
      a: { requested: 5, effective: 5 },
      b: { requested: 5, effective: 5 },
    });
  });

  it("clamps the others when one counted connection is missing", () => {
    const { clamped, jobs } = planWorkerConcurrency({
      poolMax: 13,
      jobs: { [DELIVER]: idle, a: 5, b: 5 },
    });

    expect(clamped).toBe(true);
    expect(jobs).toStrictEqual({
      "webhooks.deliver": { requested: 10, effective: 10 },
      a: { requested: 5, effective: 4 },
      b: { requested: 5, effective: 4 },
    });
  });

  it("counts the connections of every declaring job", () => {
    expect(
      planWorkerConcurrency({
        poolMax: 10,
        jobs: {
          a: 5,
          x: idle,
          b: 5,
          y: { concurrency: 4, dbConnections: 1 },
        },
      }).jobs,
    ).toStrictEqual({
      a: { requested: 5, effective: 2 },
      x: { requested: 10, effective: 10 },
      b: { requested: 5, effective: 2 },
      y: { requested: 4, effective: 4 },
    });
  });

  it("leaves the others one slot when the declared connections take the pool", () => {
    expect(
      planWorkerConcurrency({ poolMax: 3, jobs: { [DELIVER]: idle, a: 5 } })
        .jobs,
    ).toStrictEqual({
      "webhooks.deliver": { requested: 10, effective: 10 },
      a: { requested: 5, effective: 1 },
    });
  });

  it("plans a job that is alone in the worker", () => {
    expect(
      planWorkerConcurrency({ poolMax: 3, jobs: { [DELIVER]: idle } }).jobs,
    ).toStrictEqual({ "webhooks.deliver": { requested: 10, effective: 10 } });
  });

  test.prop([
    fc.integer({ min: 3, max: 100 }),
    fc.integer({ min: 1, max: 20 }),
    fc.array(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 12 }),
  ])(
    "never takes a slot from a declaring job or the last slot from another one",
    (poolMax, concurrency, others) => {
      const { jobs } = planWorkerConcurrency({
        poolMax,
        jobs: {
          [DELIVER]: { concurrency, dbConnections: 1 },
          ...Object.fromEntries(
            others.map((requested, index) => [`job-${index}`, requested]),
          ),
        },
      });

      expect(jobs[DELIVER]?.effective).toBe(concurrency);
      expect(
        Object.values(jobs).every(
          ({ requested, effective }) =>
            Number.isInteger(effective) &&
            effective >= 1 &&
            effective <= requested,
        ),
      ).toBe(true);
    },
  );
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

  it("fits the seven queues into a pool of 10", () => {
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
