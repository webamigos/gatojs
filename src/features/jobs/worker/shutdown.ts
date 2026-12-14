import type { Logger } from "@gatojs/observability";
import { logger } from "@/shared/lib/logger";

export interface ShutdownWorker {
  close(force?: boolean): Promise<void>;
  cancelAllJobs(reason?: string): void;
}

export interface ShutdownSteps {
  markUnhealthy(): void;
  stopRelay(): Promise<void>;
  workers: readonly ShutdownWorker[];
  waitForFailedReports(): Promise<void>;
  closeQueues(): Promise<void>;
  disconnectPrisma(): Promise<void>;
  closeHttp(): Promise<void>;
  flushLogSinks(): Promise<void>;
  flushTelemetry(): Promise<void>;
  exit(code: number): void;
}

type ShutdownSignal = "SIGTERM" | "SIGINT";

interface SignalTarget {
  on(event: ShutdownSignal, listener: (signal: string) => void): unknown;
}

const WORKER_SHUTDOWN_TIMEOUT_REASON = "worker shutdown timeout";
const TIMED_OUT = Symbol("timed out");

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withinTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function forceClose(
  workers: readonly ShutdownWorker[],
): Promise<PromiseSettledResult<void>[]> {
  for (const worker of workers) {
    worker.cancelAllJobs(WORKER_SHUTDOWN_TIMEOUT_REASON);
  }
  return Promise.allSettled(workers.map((worker) => worker.close(true)));
}

async function closeWorkers(
  workers: readonly ShutdownWorker[],
  timeoutMs: number,
): Promise<void> {
  const closing = Promise.allSettled(workers.map((worker) => worker.close()));
  const outcome = await withinTimeout(closing, timeoutMs);
  const results = outcome === TIMED_OUT ? await forceClose(workers) : outcome;
  const failures = results
    .filter((result) => result.status === "rejected")
    .map((result) => errorMessage(result.reason));
  if (failures.length > 0) {
    throw new Error(failures.join("; "));
  }
}

export function createShutdown(
  steps: ShutdownSteps,
  options: { timeoutMs: number; log?: Logger },
): (signal: string) => Promise<void> {
  const log = options.log ?? logger;
  let running: Promise<void> | undefined;

  async function runSteps(): Promise<boolean> {
    let succeeded = true;
    const step = async (name: string, fn: () => Promise<void> | void) => {
      try {
        await fn();
      } catch (error) {
        succeeded = false;
        log.error("shutdown step failed", {
          step: name,
          error: errorMessage(error),
        });
      }
    };
    await step("markUnhealthy", () => steps.markUnhealthy());
    await step("stopRelay", () => steps.stopRelay());
    await step("closeWorkers", () =>
      closeWorkers(steps.workers, options.timeoutMs),
    );
    await step("waitForFailedReports", () => steps.waitForFailedReports());
    await step("closeQueues", () => steps.closeQueues());
    await step("disconnectPrisma", () => steps.disconnectPrisma());
    await step("closeHttp", () => steps.closeHttp());
    await step("flushLogSinks", () => steps.flushLogSinks());
    await step("flushTelemetry", () => steps.flushTelemetry());
    return succeeded;
  }

  async function shutdown(signal: string): Promise<void> {
    log.info("shutdown started", { signal });
    const succeeded = await runSteps();
    steps.exit(succeeded ? 0 : 1);
  }

  return (signal) => {
    if (running !== undefined) {
      log.info("shutdown already in progress", { signal });
      return running;
    }
    running = shutdown(signal);
    return running;
  };
}

export function installShutdownHandlers(
  shutdown: (signal: string) => Promise<void>,
  target: SignalTarget = process,
): void {
  const handle = (signal: string) => {
    void shutdown(signal);
  };
  target.on("SIGTERM", handle);
  target.on("SIGINT", handle);
}
