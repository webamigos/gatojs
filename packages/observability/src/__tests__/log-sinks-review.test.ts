import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureLogging,
  createLogger,
  flushLogSinks,
  type LogRecord,
  type LogSink,
} from "../index";

function spyOnOutputs() {
  return {
    stdout: vi.spyOn(process.stdout, "write").mockImplementation(() => true),
    stderr: vi.spyOn(process.stderr, "write").mockImplementation(() => true),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
  };
}

function memory(name: string) {
  const records: LogRecord[] = [];
  const sink: LogSink = {
    name,
    write(record) {
      records.push(record);
    },
  };
  return { sink, records };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TARGET_ENV", undefined);
  vi.stubEnv("LOG_FORMAT", "none");
  vi.stubEnv("LOG_LEVEL", undefined);
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
});

afterEach(() => {
  configureLogging({ sinks: [] });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("log sinks: reentrancy", () => {
  it("a sink that logs from write does not recurse and the nested record reaches no sink", () => {
    const output = spyOnOutputs();
    const logger = createLogger("acme");
    let writes = 0;
    const chatty: LogSink = {
      name: "chatty",
      write() {
        writes += 1;
        if (writes < 50) {
          logger.info("nested");
        }
      },
    };
    const m = memory("m");
    configureLogging({ sinks: [chatty, m.sink] });

    expect(() => logger.info("outer")).not.toThrow();

    expect(writes).toBe(1);
    expect(m.records.map((record) => record.message)).toEqual(["outer"]);
    expect(output.stderr).not.toHaveBeenCalled();
  });

  it("a sink that logs after an await does not feed itself either", async () => {
    const output = spyOnOutputs();
    const logger = createLogger("acme");
    let writes = 0;
    const chatty: LogSink = {
      name: "chatty",
      async write() {
        writes += 1;
        if (writes < 50) {
          logger.info("before await");
          await Promise.resolve();
          logger.info("after await");
        }
      },
    };
    const m = memory("m");
    configureLogging({ sinks: [chatty, m.sink] });

    logger.info("outer");
    await vi.advanceTimersByTimeAsync(0);

    expect(writes).toBe(1);
    expect(m.records.map((record) => record.message)).toEqual(["outer"]);
    expect(output.stderr).not.toHaveBeenCalled();
  });

  it("a later top-level record is delivered again after a reentrant write", () => {
    spyOnOutputs();
    const logger = createLogger("acme");
    let writes = 0;
    const chatty: LogSink = {
      name: "chatty",
      write() {
        writes += 1;
        if (writes < 50) {
          logger.info("nested");
        }
      },
    };
    const m = memory("m");
    configureLogging({ sinks: [chatty, m.sink] });

    logger.info("first");
    logger.info("second");

    expect(writes).toBe(2);
    expect(m.records.map((record) => record.message)).toEqual([
      "first",
      "second",
    ]);
  });

  it("a sink that logs and then throws does not leave the guard set", () => {
    const output = spyOnOutputs();
    const logger = createLogger("acme");
    const failing: LogSink = {
      name: "failing",
      write() {
        logger.info("nested");
        throw new Error("down");
      },
    };
    const m = memory("m");
    configureLogging({ sinks: [failing, m.sink] });

    logger.info("first");
    logger.info("second");

    expect(m.records.map((record) => record.message)).toEqual([
      "first",
      "second",
    ]);
    expect(output.stderr.mock.calls).toEqual([
      ['log sink "failing" failed: Error\n'],
      ['log sink "failing" failed: Error\n'],
    ]);
  });
});

describe("log sinks: failure messages", () => {
  it("never puts the error message of a throwing sink on stderr", () => {
    const output = spyOnOutputs();
    configureLogging({
      sinks: [
        {
          name: "datadog",
          write() {
            throw new Error("request failed api_key=SECRETVALUE123");
          },
        },
      ],
    });

    createLogger("acme").info("i");

    expect(output.stderr.mock.calls).toEqual([
      ['log sink "datadog" failed: Error\n'],
    ]);
  });

  it("names the error class of a rejected write", async () => {
    const output = spyOnOutputs();
    class HttpError extends Error {
      name = "HttpError";
    }
    configureLogging({
      sinks: [
        {
          name: "datadog",
          write: () =>
            Promise.reject(new HttpError("401 api_key=SECRETVALUE123")),
        },
      ],
    });

    createLogger("acme").info("i");
    await vi.advanceTimersByTimeAsync(0);

    expect(output.stderr.mock.calls).toEqual([
      ['log sink "datadog" failed: HttpError\n'],
    ]);
  });

  it("does not print a thrown string that holds a secret", () => {
    const output = spyOnOutputs();
    configureLogging({
      sinks: [
        {
          name: "datadog",
          write() {
            throw "api_key=SECRETVALUE123";
          },
        },
      ],
    });

    createLogger("acme").info("i");

    expect(output.stderr).toHaveBeenCalledTimes(1);
    const line = String(output.stderr.mock.calls[0][0]);
    expect(line).toContain('log sink "datadog" failed');
    expect(line).not.toContain("SECRETVALUE123");
  });

  it("does not print the message of a failing flush", async () => {
    const output = spyOnOutputs();
    configureLogging({
      sinks: [
        {
          name: "datadog",
          write() {},
          flush: () => Promise.reject(new Error("api_key=SECRETVALUE123")),
        },
      ],
    });

    await flushLogSinks(100);

    expect(output.stderr).toHaveBeenCalledTimes(1);
    const line = String(output.stderr.mock.calls[0][0]);
    expect(line).toContain('log sink "datadog" flush failed');
    expect(line).not.toContain("SECRETVALUE123");
  });
});
