import { AsyncLocalStorage } from "node:async_hooks";
import type { LogLevel, LogRecord } from "./log-output";

export interface LogSink {
  name: string;
  level?: LogLevel;
  write(record: LogRecord): void | Promise<void>;
  flush?(): Promise<void>;
}

export interface ConfigureLoggingOptions {
  sinks?: readonly LogSink[];
  service?: string;
}

interface LoggingState {
  sinks: readonly LogSink[];
  service?: string;
}

const STATE_KEY = Symbol.for("gatojs.log-sinks");
const DELIVERY_KEY = Symbol.for("gatojs.log-sink-delivery");

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

type GlobalWithLoggingState = typeof globalThis & {
  [STATE_KEY]?: LoggingState;
  [DELIVERY_KEY]?: AsyncLocalStorage<true>;
};

// WHY: a sink that logs, even after an await, must not feed itself; the store marks every
// call made from inside a delivery, and the bundles share it through globalThis.
function deliveryScope(): AsyncLocalStorage<true> {
  const holder = globalThis as GlobalWithLoggingState;
  holder[DELIVERY_KEY] ??= new AsyncLocalStorage<true>();
  return holder[DELIVERY_KEY];
}

function loggingState(): LoggingState {
  const holder = globalThis as GlobalWithLoggingState;
  holder[STATE_KEY] ??= { sinks: [] };
  return holder[STATE_KEY];
}

export function levelPasses(level: LogLevel, threshold: LogLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[threshold];
}

export function defineLogSink(sink: LogSink): LogSink {
  if (sink.name.trim() === "") {
    throw new Error("log sink name must not be blank");
  }
  return sink;
}

export function configureLogging(options: ConfigureLoggingOptions): void {
  const holder = globalThis as GlobalWithLoggingState;
  holder[STATE_KEY] = {
    sinks: [...(options.sinks ?? [])],
    service: options.service,
  };
}

export function installedLogging(): ConfigureLoggingOptions {
  const state = loggingState();
  return { sinks: state.sinks, service: state.service };
}

export function configuredService(): string | undefined {
  return loggingState().service;
}

export function hasLogSinks(): boolean {
  return loggingState().sinks.length > 0;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "non-Error value";
}

function reportSinkFailure(name: string, error: unknown) {
  process.stderr.write(`log sink "${name}" failed: ${errorName(error)}\n`);
}

export function deliverToSinks(record: LogRecord): void {
  const scope = deliveryScope();
  if (scope.getStore() === true) {
    return;
  }
  scope.run(true, () => writeToSinks(record));
}

function writeToSinks(record: LogRecord): void {
  for (const sink of loggingState().sinks) {
    if (sink.level !== undefined && !levelPasses(record.level, sink.level)) {
      continue;
    }
    try {
      const result = sink.write(record);
      if (result instanceof Promise) {
        result.catch((error: unknown) => reportSinkFailure(sink.name, error));
      }
    } catch (error) {
      reportSinkFailure(sink.name, error);
    }
  }
}

async function flushWithTimeout(sink: LogSink, timeoutMs: number) {
  if (sink.flush === undefined) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      Promise.resolve()
        .then(() => sink.flush?.())
        .then(() => "done" as const),
      timedOut,
    ]);
    if (outcome === "timeout") {
      process.stderr.write(
        `log sink "${sink.name}" flush timed out after ${timeoutMs} ms\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `log sink "${sink.name}" flush failed: ${errorName(error)}\n`,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function flushLogSinks(timeoutMs: number): Promise<void> {
  await Promise.all(
    loggingState().sinks.map((sink) => flushWithTimeout(sink, timeoutMs)),
  );
}
