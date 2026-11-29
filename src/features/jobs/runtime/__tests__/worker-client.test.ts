// @vitest-environment node
import { EventEmitter } from "node:events";
import type { Logger } from "@gatojs/observability";
import type { Worker } from "bullmq";
import { describe, expect, it } from "vitest";
import type { FailedJob } from "../failed-report";
import { attachWorkerListeners, workerTimingOptions } from "../worker-client";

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

function failedJob(overrides: Partial<FailedJob> = {}): FailedJob {
  return {
    id: "job-1",
    name: "x.y",
    data: {},
    attemptsMade: 3,
    failedReason: "boom",
    updateData: async () => undefined,
    ...overrides,
  };
}

function setup() {
  const emitter = new EventEmitter();
  const log = recordingLogger();
  const reported: FailedJob[] = [];
  const logError = attachWorkerListeners(emitter as unknown as Worker, {
    job: "x.y",
    log,
    reporter: {
      report: async (job) => {
        reported.push(job);
        return true;
      },
    },
  });
  return { emitter, log, reported, logError };
}

describe("attachWorkerListeners", () => {
  it("logs a worker error event at error with the job name", () => {
    const { emitter, log } = setup();

    emitter.emit("error", new Error("ECONNREFUSED"));

    expect(log.entries).toStrictEqual([
      {
        level: "error",
        message: "redis connection error",
        attributes: { error: "ECONNREFUSED", job: "x.y" },
      },
    ]);
  });

  it("returns the same throttled logger, which also names the job", () => {
    const { log, logError } = setup();

    logError(new Error("run failed"));

    expect(log.entries).toStrictEqual([
      {
        level: "error",
        message: "redis connection error",
        attributes: { error: "run failed", job: "x.y" },
      },
    ]);
  });

  it("reports a final failure from the failed event", () => {
    const { emitter, reported } = setup();
    const job = failedJob({ finishedOn: 1_764_410_000_000 });

    emitter.emit("failed", job, new Error("boom"));

    expect(reported).toStrictEqual([job]);
  });

  it("does not report a failed attempt that will be retried", () => {
    const { emitter, reported } = setup();

    emitter.emit("failed", failedJob(), new Error("boom"));

    expect(reported).toStrictEqual([]);
  });

  it("ignores a failed event without a job", () => {
    const { emitter, reported } = setup();

    emitter.emit("failed", undefined, new Error("boom"));

    expect(reported).toStrictEqual([]);
  });
});

describe("workerTimingOptions", () => {
  it("passes both overrides as BullMQ options", () => {
    expect(workerTimingOptions(1000, 500)).toStrictEqual({
      lockDuration: 1000,
      stalledInterval: 500,
    });
  });

  it("leaves BullMQ defaults alone when nothing is given", () => {
    expect(workerTimingOptions(undefined, undefined)).toStrictEqual({});
  });

  it("passes only the lock duration when no stalled interval is given", () => {
    expect(workerTimingOptions(30_000, undefined)).toStrictEqual({
      lockDuration: 30_000,
    });
  });
});
