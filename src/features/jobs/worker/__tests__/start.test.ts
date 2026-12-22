// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { RegisteredJob } from "@/shared/lib/jobs";
import {
  checkWorker,
  startWorker,
  type StartWorkerDeps,
  type WorkerJobsInput,
} from "../start";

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

function job(name: string, concurrency?: number): RegisteredJob {
  return {
    name,
    module: "fixture",
    definition: {
      scope: "system",
      payload: z.object({}),
      run: () => undefined,
      ...(concurrency === undefined ? {} : { concurrency }),
    },
  };
}

interface Harness {
  deps: StartWorkerDeps;
  calls: string[];
  workersInput: WorkerJobsInput[];
  log: Logger & { entries: LogEntry[] };
}

function harness(
  overrides: Partial<StartWorkerDeps> = {},
  jobs: readonly RegisteredJob[] = [job("a"), job("b")],
): Harness {
  const calls: string[] = [];
  const workersInput: WorkerJobsInput[] = [];
  const log = recordingLogger();
  const deps: StartWorkerDeps = {
    poolMax: 20,
    defaultConcurrency: 5,
    log,
    verifyEnv: () => {
      calls.push("verifyEnv");
    },
    loadJobs: () => {
      calls.push("loadJobs");
      return jobs;
    },
    checkEviction: async () => {
      calls.push("checkEviction");
    },
    createWorkers: async (input) => {
      calls.push("createWorkers");
      workersInput.push(input);
      return input.jobs.map((entry) => ({
        job: entry.name,
        run: () => {
          calls.push(`run:${entry.name}`);
        },
      }));
    },
    reconcileSchedules: async () => {
      calls.push("reconcileSchedules");
    },
    startRelay: async () => {
      calls.push("startRelay");
    },
    installShutdownHandlers: () => {
      calls.push("installShutdownHandlers");
    },
    startHttp: async () => {
      calls.push("startHttp");
    },
    ...overrides,
  };
  return { deps, calls, workersInput, log };
}

describe("startWorker", () => {
  it("boots in the order of spec 6.2 and runs the workers last", async () => {
    const { deps, calls } = harness();

    await startWorker(deps);

    expect(calls).toStrictEqual([
      "verifyEnv",
      "loadJobs",
      "checkEviction",
      "createWorkers",
      "reconcileSchedules",
      "startRelay",
      "installShutdownHandlers",
      "startHttp",
      "run:a",
      "run:b",
    ]);
  });

  it("runs every worker exactly once", async () => {
    const { deps, calls } = harness({}, [job("a"), job("b"), job("c")]);

    await startWorker(deps);

    expect(calls.filter((call) => call.startsWith("run:"))).toStrictEqual([
      "run:a",
      "run:b",
      "run:c",
    ]);
  });

  it("does nothing after the eviction check throws and never runs a worker", async () => {
    const refused = new Error("redis maxmemory-policy is allkeys-lru");
    const { deps, calls } = harness({
      checkEviction: async () => {
        calls.push("checkEviction");
        throw refused;
      },
    });

    await expect(startWorker(deps)).rejects.toBe(refused);
    expect(calls).toStrictEqual(["verifyEnv", "loadJobs", "checkEviction"]);
  });

  it("stops before the registry when the env check throws", async () => {
    const invalid = new Error("REDIS_URL is required");
    const { deps, calls } = harness({
      verifyEnv: () => {
        calls.push("verifyEnv");
        throw invalid;
      },
    });

    await expect(startWorker(deps)).rejects.toBe(invalid);
    expect(calls).toStrictEqual(["verifyEnv"]);
  });

  it("never runs a worker when the HTTP server fails to start", async () => {
    const { deps, calls } = harness({
      startHttp: async () => {
        calls.push("startHttp");
        throw new Error("EADDRINUSE");
      },
    });

    await expect(startWorker(deps)).rejects.toThrow("EADDRINUSE");
    expect(calls.filter((call) => call.startsWith("run:"))).toStrictEqual([]);
  });

  it("never runs a worker when schedule reconciliation fails", async () => {
    const { deps, calls } = harness({
      reconcileSchedules: async () => {
        calls.push("reconcileSchedules");
        throw new Error("redis down");
      },
    });

    await expect(startWorker(deps)).rejects.toThrow("redis down");
    expect(calls).not.toContain("installShutdownHandlers");
    expect(calls.filter((call) => call.startsWith("run:"))).toStrictEqual([]);
  });

  it("hands the shutdown handler the workers it created", async () => {
    let handed: readonly { job: string }[] = [];
    const { deps } = harness({
      installShutdownHandlers: (workers) => {
        handed = workers;
      },
    });

    await startWorker(deps);

    expect(handed.map((worker) => worker.job)).toStrictEqual(["a", "b"]);
  });
});

describe("startWorker concurrency plan", () => {
  const clampedJobs = [job("a", 5), job("b", 5), job("c", 1)];

  it("logs the clamped plan for JOBS_DB_POOL_MAX=5 and requests 5, 5 and 1", async () => {
    const { deps, log } = harness({ poolMax: 5 }, clampedJobs);

    await startWorker(deps);

    const plans = log.entries
      .map((entry) => entry.attributes?.plan)
      .filter((plan) => plan !== undefined);
    expect(plans).toContainEqual(
      expect.objectContaining({ budget: 3, totalRequested: 11, clamped: true }),
    );
  });

  it("gives every job a concurrency of at least 1 under the clamp", async () => {
    const { deps, workersInput } = harness({ poolMax: 5 }, clampedJobs);

    await startWorker(deps);

    expect(workersInput[0]?.concurrency).toStrictEqual({ a: 1, b: 1, c: 1 });
  });

  it("keeps the requested concurrency when the pool is large enough", async () => {
    const { deps, workersInput } = harness({ poolMax: 20 }, clampedJobs);

    await startWorker(deps);

    expect(workersInput[0]?.concurrency).toStrictEqual({ a: 5, b: 5, c: 1 });
  });

  it("keeps the slots of a job that declares its database connections", async () => {
    const deliver = job("webhooks.deliver", 10);
    const { deps, workersInput } = harness({ poolMax: 10 }, [
      {
        ...deliver,
        definition: { ...deliver.definition, dbConnections: 2 },
      },
      job("a", 5),
      job("b"),
    ]);

    await startWorker(deps);

    expect(workersInput[0]?.concurrency).toStrictEqual({
      "webhooks.deliver": 10,
      a: 3,
      b: 3,
    });
  });

  it("uses JOBS_CONCURRENCY for a job without its own concurrency", async () => {
    const { deps, workersInput } = harness(
      { poolMax: 20, defaultConcurrency: 3 },
      [job("a"), job("b", 2)],
    );

    await startWorker(deps);

    expect(workersInput[0]?.concurrency).toStrictEqual({ a: 3, b: 2 });
  });

  it("passes the loaded jobs to createWorkers", async () => {
    const { deps, workersInput } = harness({}, clampedJobs);

    await startWorker(deps);

    expect(workersInput[0]?.jobs.map((entry) => entry.name)).toStrictEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("checkWorker", () => {
  it("verifies the env and loads the job registry, in that order, and nothing else", async () => {
    const { deps, calls } = harness();

    await checkWorker(deps);

    expect(calls).toStrictEqual(["verifyEnv", "loadJobs"]);
  });

  it("fails when the env is invalid and does not load the registry", async () => {
    const invalid = new Error("REDIS_URL is required");
    const { deps, calls } = harness({
      verifyEnv: () => {
        calls.push("verifyEnv");
        throw invalid;
      },
    });

    await expect(async () => checkWorker(deps)).rejects.toBe(invalid);
    expect(calls).toStrictEqual(["verifyEnv"]);
  });

  it("fails when the registry or gato.config.ts is invalid", async () => {
    const { deps } = harness({
      loadJobs: () => {
        throw new Error("unknown schedule x.y");
      },
    });

    await expect(async () => checkWorker(deps)).rejects.toThrow(
      "unknown schedule x.y",
    );
  });

  it("neither starts http nor runs workers when a shutdown signal arrives right after the handlers are installed", async () => {
    let shuttingDown = false;
    const { deps, calls } = harness({
      installShutdownHandlers: () => {
        calls.push("installShutdownHandlers");
        shuttingDown = true;
      },
      isShuttingDown: () => shuttingDown,
    } as Partial<StartWorkerDeps>);

    await startWorker(deps);

    expect(calls).not.toContain("startHttp");
    expect(calls.filter((call) => call.startsWith("run:"))).toStrictEqual([]);
  });

  it("does not run workers when a shutdown signal arrives while http is starting", async () => {
    let shuttingDown = false;
    const { deps, calls } = harness({
      startHttp: async () => {
        calls.push("startHttp");
        shuttingDown = true;
      },
      isShuttingDown: () => shuttingDown,
    } as Partial<StartWorkerDeps>);

    await startWorker(deps);

    expect(calls.filter((call) => call.startsWith("run:"))).toStrictEqual([]);
  });
});
