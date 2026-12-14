// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createShutdown,
  installShutdownHandlers,
  type ShutdownSteps,
  type ShutdownWorker,
} from "../shutdown";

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

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface FakeWorkerOptions {
  closeWaits?: Promise<void>;
  closeError?: Error;
}

function fakeWorker(
  name: string,
  calls: string[],
  options: FakeWorkerOptions = {},
): ShutdownWorker {
  return {
    async close(force) {
      calls.push(force === true ? `${name}:close(true)` : `${name}:close`);
      if (force === true) {
        return;
      }
      if (options.closeWaits !== undefined) {
        await options.closeWaits;
      }
      if (options.closeError !== undefined) {
        throw options.closeError;
      }
    },
    cancelAllJobs(reason) {
      calls.push(`${name}:cancel:${reason ?? ""}`);
    },
  };
}

type AsyncStep =
  | "stopRelay"
  | "waitForFailedReports"
  | "closeQueues"
  | "disconnectPrisma"
  | "closeHttp"
  | "flushLogSinks"
  | "flushTelemetry";

function fakeSteps(
  calls: string[],
  options: {
    workers?: readonly ShutdownWorker[];
    failing?: Partial<Record<AsyncStep, Error>>;
    waits?: Partial<Record<AsyncStep, Promise<void>>>;
    markUnhealthyError?: Error;
  } = {},
): ShutdownSteps {
  const step = (name: AsyncStep) => async () => {
    calls.push(name);
    const wait = options.waits?.[name];
    if (wait !== undefined) {
      await wait;
    }
    const error = options.failing?.[name];
    if (error !== undefined) {
      throw error;
    }
  };
  return {
    markUnhealthy: () => {
      calls.push("markUnhealthy");
      if (options.markUnhealthyError !== undefined) {
        throw options.markUnhealthyError;
      }
    },
    stopRelay: step("stopRelay"),
    workers: options.workers ?? [
      fakeWorker("w1", calls),
      fakeWorker("w2", calls),
    ],
    waitForFailedReports: step("waitForFailedReports"),
    closeQueues: step("closeQueues"),
    disconnectPrisma: step("disconnectPrisma"),
    closeHttp: step("closeHttp"),
    flushLogSinks: step("flushLogSinks"),
    flushTelemetry: step("flushTelemetry"),
    exit: (code) => {
      calls.push(`exit:${code}`);
    },
  };
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 20; tick += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createShutdown: order", () => {
  it("runs health, relay, workers, failed reports, queues, Prisma, HTTP, log sinks, telemetry, then exits 0", async () => {
    const calls: string[] = [];
    const shutdown = createShutdown(fakeSteps(calls), {
      timeoutMs: 1000,
      log: recordingLogger(),
    });

    await shutdown("SIGTERM");

    expect(calls).toStrictEqual([
      "markUnhealthy",
      "stopRelay",
      "w1:close",
      "w2:close",
      "waitForFailedReports",
      "closeQueues",
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:0",
    ]);
  });

  it("closes the workers only after the relay stopped", async () => {
    const calls: string[] = [];
    const relay = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, { waits: { stopRelay: relay.promise } }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls).toStrictEqual(["markUnhealthy", "stopRelay"]);
    relay.resolve();
    await done;

    expect(calls).toContain("w1:close");
  });

  it("closes the workers in parallel and waits for all of them before the failed reports", async () => {
    const calls: string[] = [];
    const first = deferred();
    const second = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, {
        workers: [
          fakeWorker("w1", calls, { closeWaits: first.promise }),
          fakeWorker("w2", calls, { closeWaits: second.promise }),
        ],
      }),
      { timeoutMs: 60_000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls).toStrictEqual([
      "markUnhealthy",
      "stopRelay",
      "w1:close",
      "w2:close",
    ]);
    first.resolve();
    await flush();
    expect(calls).not.toContain("waitForFailedReports");
    second.resolve();
    await done;

    expect(calls.slice(4)).toStrictEqual([
      "waitForFailedReports",
      "closeQueues",
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:0",
    ]);
  });

  it("waits for the failed reports before closing the queues", async () => {
    const calls: string[] = [];
    const reports = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, { waits: { waitForFailedReports: reports.promise } }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls.at(-1)).toBe("waitForFailedReports");
    reports.resolve();
    await done;

    expect(calls.at(-1)).toBe("exit:0");
  });

  it("flushes telemetry after closing HTTP and before exit", async () => {
    const calls: string[] = [];
    const http = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, { waits: { closeHttp: http.promise } }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls).not.toContain("flushTelemetry");
    http.resolve();
    await done;

    expect(calls.slice(-2)).toStrictEqual(["flushTelemetry", "exit:0"]);
  });
});

describe("createShutdown: log sinks", () => {
  it("flushes the log sinks after closing HTTP and before telemetry", async () => {
    const calls: string[] = [];
    const http = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, { waits: { closeHttp: http.promise } }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls).not.toContain("flushLogSinks");
    http.resolve();
    await done;

    expect(calls.slice(-3)).toStrictEqual([
      "flushLogSinks",
      "flushTelemetry",
      "exit:0",
    ]);
  });

  it("waits for the log sink flush before flushing telemetry", async () => {
    const calls: string[] = [];
    const sinks = deferred();
    const shutdown = createShutdown(
      fakeSteps(calls, { waits: { flushLogSinks: sinks.promise } }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await flush();
    expect(calls.at(-1)).toBe("flushLogSinks");
    sinks.resolve();
    await done;

    expect(calls.slice(-2)).toStrictEqual(["flushTelemetry", "exit:0"]);
  });

  it("logs a failing log sink flush, still flushes telemetry and exits 1", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(
      fakeSteps(calls, { failing: { flushLogSinks: new Error("x") } }),
      { timeoutMs: 1000, log },
    );

    await shutdown("SIGTERM");

    expect(calls.slice(-3)).toStrictEqual([
      "flushLogSinks",
      "flushTelemetry",
      "exit:1",
    ]);
    expect(log.entries.filter((entry) => entry.level === "error")).toEqual([
      {
        level: "error",
        message: "shutdown step failed",
        attributes: { step: "flushLogSinks", error: "x" },
      },
    ]);
  });
});

describe("createShutdown: worker timeout", () => {
  it("cancels jobs and forces close only after the timeout when a worker does not close", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const never = new Promise<void>(() => undefined);
    const shutdown = createShutdown(
      fakeSteps(calls, {
        workers: [
          fakeWorker("w1", calls, { closeWaits: never }),
          fakeWorker("w2", calls),
        ],
      }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).not.toContain("w1:cancel:worker shutdown timeout");
    expect(calls).not.toContain("w1:close(true)");
    expect(calls).not.toContain("waitForFailedReports");
    await vi.advanceTimersByTimeAsync(1);
    await done;

    const cancel = calls.indexOf("w1:cancel:worker shutdown timeout");
    const forced = calls.indexOf("w1:close(true)");
    expect(cancel).toBeGreaterThan(-1);
    expect(forced).toBeGreaterThan(cancel);
    expect(calls.indexOf("waitForFailedReports")).toBeGreaterThan(forced);
    expect(calls.slice(-7)).toStrictEqual([
      "waitForFailedReports",
      "closeQueues",
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:0",
    ]);
  });

  it("never cancels or forces close when every worker closes in time", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const shutdown = createShutdown(fakeSteps(calls), {
      timeoutMs: 1000,
      log: recordingLogger(),
    });

    await shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(calls.some((call) => call.includes(":cancel:"))).toBe(false);
    expect(calls.some((call) => call.endsWith(":close(true)"))).toBe(false);
  });
});

describe("createShutdown: runs once", () => {
  it("ignores a second SIGTERM: no step runs twice and the same promise is returned", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(fakeSteps(calls), {
      timeoutMs: 1000,
      log,
    });

    const first = shutdown("SIGTERM");
    const second = shutdown("SIGTERM");
    await first;

    expect(second).toBe(first);
    expect(calls.filter((call) => call === "markUnhealthy")).toHaveLength(1);
    expect(calls.filter((call) => call === "exit:0")).toHaveLength(1);
    expect(calls.filter((call) => call === "w1:close")).toHaveLength(1);
    expect(log.entries).toContainEqual(
      expect.objectContaining({
        level: "info",
        message: "shutdown already in progress",
      }),
    );
  });

  it("ignores SIGINT after SIGTERM, also after the first shutdown finished", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(fakeSteps(calls), {
      timeoutMs: 1000,
      log,
    });

    const first = shutdown("SIGTERM");
    await first;
    const second = shutdown("SIGINT");
    await second;

    expect(second).toBe(first);
    expect(calls.filter((call) => call === "stopRelay")).toHaveLength(1);
    expect(calls.filter((call) => call.startsWith("exit:"))).toHaveLength(1);
  });
});

describe("createShutdown: failing steps", () => {
  it("logs a failing step with its name, runs the rest and exits 1", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(
      fakeSteps(calls, { failing: { closeQueues: new Error("redis gone") } }),
      { timeoutMs: 1000, log },
    );

    await shutdown("SIGTERM");

    expect(calls.slice(-5)).toStrictEqual([
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:1",
    ]);
    expect(calls).not.toContain("exit:0");
    const errors = log.entries.filter((entry) => entry.level === "error");
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors[0])).toContain("closeQueues");
  });

  it("goes on after markUnhealthy throws and exits 1", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(
      fakeSteps(calls, { markUnhealthyError: new Error("health down") }),
      { timeoutMs: 1000, log },
    );

    await shutdown("SIGTERM");

    expect(calls).toStrictEqual([
      "markUnhealthy",
      "stopRelay",
      "w1:close",
      "w2:close",
      "waitForFailedReports",
      "closeQueues",
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:1",
    ]);
    expect(JSON.stringify(log.entries)).toContain("markUnhealthy");
  });

  it("exits 1 after a failing telemetry flush", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(
      fakeSteps(calls, { failing: { flushTelemetry: new Error("otlp down") } }),
      { timeoutMs: 1000, log },
    );

    await shutdown("SIGTERM");

    expect(calls.slice(-2)).toStrictEqual(["flushTelemetry", "exit:1"]);
    expect(log.entries.filter((entry) => entry.level === "error")).toHaveLength(
      1,
    );
  });

  it("logs a worker that fails to close, still runs the later steps and exits 1", async () => {
    const calls: string[] = [];
    const log = recordingLogger();
    const shutdown = createShutdown(
      fakeSteps(calls, {
        workers: [
          fakeWorker("w1", calls, { closeError: new Error("close failed") }),
          fakeWorker("w2", calls),
        ],
      }),
      { timeoutMs: 1000, log },
    );

    await shutdown("SIGTERM");

    expect(calls.slice(-7)).toStrictEqual([
      "waitForFailedReports",
      "closeQueues",
      "disconnectPrisma",
      "closeHttp",
      "flushLogSinks",
      "flushTelemetry",
      "exit:1",
    ]);
    expect(
      log.entries.filter((entry) => entry.level === "error").length,
    ).toBeGreaterThanOrEqual(1);
  });
});

type StepName = "markUnhealthy" | "closeWorkers" | AsyncStep;

function stepFailure(
  step: StepName,
  calls: string[],
  failure: Error,
): Parameters<typeof fakeSteps>[1] {
  if (step === "closeWorkers") {
    return {
      workers: [
        fakeWorker("w1", calls, { closeError: failure }),
        fakeWorker("w2", calls),
      ],
    };
  }
  if (step === "markUnhealthy") {
    return { markUnhealthyError: failure };
  }
  return { failing: { [step]: failure } };
}

describe("createShutdown: step names in the error log", () => {
  it.each([
    "markUnhealthy",
    "stopRelay",
    "closeWorkers",
    "waitForFailedReports",
    "closeQueues",
    "disconnectPrisma",
    "closeHttp",
    "flushLogSinks",
    "flushTelemetry",
  ] as const)("names %s when it fails", async (step) => {
    const calls: string[] = [];
    const log = recordingLogger();
    const failure = new Error(`${step} broke`);
    const options = stepFailure(step, calls, failure);
    const shutdown = createShutdown(fakeSteps(calls, options), {
      timeoutMs: 1000,
      log,
    });

    await shutdown("SIGTERM");

    const errors = log.entries.filter((entry) => entry.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.attributes).toEqual(expect.objectContaining({ step }));
    expect(calls.at(-1)).toBe("exit:1");
  });
});

describe("createShutdown: timers", () => {
  it("leaves no timer behind when the workers close in time", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const shutdown = createShutdown(fakeSteps(calls), {
      timeoutMs: 30_000,
      log: recordingLogger(),
    });

    await shutdown("SIGTERM");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind after a forced close", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const shutdown = createShutdown(
      fakeSteps(calls, {
        workers: [
          fakeWorker("w1", calls, {
            closeWaits: new Promise<void>(() => undefined),
          }),
        ],
      }),
      { timeoutMs: 1000, log: recordingLogger() },
    );

    const done = shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("installShutdownHandlers", () => {
  it("registers SIGTERM and SIGINT on the target and forwards the signal", () => {
    const listeners = new Map<string, (signal: string) => void>();
    const received: string[] = [];
    const target = {
      on(event: "SIGTERM" | "SIGINT", listener: (signal: string) => void) {
        listeners.set(event, listener);
        return target;
      },
    };

    installShutdownHandlers(async (signal) => {
      received.push(signal);
    }, target);
    listeners.get("SIGTERM")?.("SIGTERM");
    listeners.get("SIGINT")?.("SIGINT");

    expect([...listeners.keys()].sort()).toStrictEqual(["SIGINT", "SIGTERM"]);
    expect(received).toStrictEqual(["SIGTERM", "SIGINT"]);
  });
});
