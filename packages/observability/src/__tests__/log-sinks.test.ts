import { context, trace, TraceFlags } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureLogging,
  createLogger,
  defineLogSink,
  flushLogSinks,
  type LogRecord,
  type LogSink,
} from "../index";

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const SPAN_ID = "b7ad6b7169203331";

function memory(name: string, level?: LogSink["level"]) {
  const records: LogRecord[] = [];
  const sink: LogSink = {
    name,
    ...(level === undefined ? {} : { level }),
    write(record) {
      records.push(record);
    },
  };
  return { sink, records };
}

function spyOnOutputs() {
  return {
    stdout: vi.spyOn(process.stdout, "write").mockImplementation(() => true),
    stderr: vi.spyOn(process.stderr, "write").mockImplementation(() => true),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
  };
}

function stubEnvironment(values: Record<string, string | undefined> = {}) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TARGET_ENV", undefined);
  vi.stubEnv("LOG_FORMAT", "none");
  vi.stubEnv("LOG_LEVEL", undefined);
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T10:00:00.000Z"));
  stubEnvironment();
});

afterEach(() => {
  configureLogging({ sinks: [] });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("log sinks: delivery", () => {
  it("a sink with its own level receives only records at or above it", () => {
    spyOnOutputs();
    const m = memory("m", "error");
    configureLogging({ sinks: [m.sink] });
    const logger = createLogger("acme");

    logger.warn("w");
    expect(m.records).toEqual([]);

    logger.error("e", { id: 1 });
    expect(m.records).toEqual([
      {
        time: "2026-12-14T10:00:00.000Z",
        level: "error",
        message: "e",
        service: "acme",
        attributes: { id: 1 },
      },
    ]);
  });

  it("a sink without a level receives every record the global level passes", () => {
    spyOnOutputs();
    stubEnvironment({ LOG_LEVEL: "debug" });
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").debug("d");

    expect(m.records.map((record) => record.level)).toEqual(["debug"]);
  });

  it("a sink level lower than LOG_LEVEL never widens what it receives", () => {
    spyOnOutputs();
    stubEnvironment({ LOG_LEVEL: "warn" });
    const m = memory("m", "debug");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records).toEqual([]);
  });

  it("LOG_LEVEL=silent delivers nothing to sinks", () => {
    spyOnOutputs();
    stubEnvironment({ LOG_LEVEL: "silent" });
    const m = memory("m", "debug");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").error("e");

    expect(m.records).toEqual([]);
  });

  it("sinks run with LOG_FORMAT=none and do not add stdout output", () => {
    const output = spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records).toHaveLength(1);
    expect(output.stdout).not.toHaveBeenCalled();
    expect(output.log).not.toHaveBeenCalled();
  });

  it("sinks run with LOG_FORMAT=json next to the stdout line", () => {
    stubEnvironment({ LOG_FORMAT: "json" });
    const output = spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records).toHaveLength(1);
    expect(output.stdout.mock.calls).toEqual([
      [
        '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"i","service":"acme"}\n',
      ],
    ]);
  });

  it("every configured sink receives the record", () => {
    spyOnOutputs();
    const a = memory("a");
    const b = memory("b");
    configureLogging({ sinks: [a.sink, b.sink] });

    createLogger("acme").info("i");

    expect([a.records.length, b.records.length]).toEqual([1, 1]);
  });

  it("an active span puts traceId and spanId on the record", () => {
    spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable(),
    );
    try {
      context.with(
        trace.setSpanContext(context.active(), {
          traceId: TRACE_ID,
          spanId: SPAN_ID,
          traceFlags: TraceFlags.SAMPLED,
        }),
        () => createLogger("acme").info("t"),
      );
    } finally {
      context.disable();
    }

    expect(m.records[0].traceId).toBe("0af7651916cd43dd8448eb211c80319c");
    expect(m.records[0].spanId).toBe("b7ad6b7169203331");
  });

  it("without an active span the record has no trace fields", () => {
    spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("t");

    expect("traceId" in m.records[0]).toBe(false);
    expect("spanId" in m.records[0]).toBe(false);
  });
});

describe("log sinks: redaction", () => {
  it("a sink receives the redacted message and attributes only", () => {
    spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });
    const logger = createLogger("acme", {
      redact: () => ({ message: "R", attributes: { k: "v" } }),
    });

    logger.info("password=hunter2", { token: "hunter2" });

    expect(m.records[0].message).toBe("R");
    expect(m.records[0].attributes).toEqual({ k: "v" });
    expect(JSON.stringify(m.records)).not.toContain("hunter2");
  });
});

describe("log sinks: service name", () => {
  it("the configured service wins on the record and in the JSON line", () => {
    stubEnvironment({ LOG_FORMAT: "json", OTEL_SERVICE_NAME: "from-env" });
    const output = spyOnOutputs();
    const m = memory("m");
    configureLogging({ service: "acme-worker", sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records[0].service).toBe("acme-worker");
    expect(String(output.stdout.mock.calls[0][0])).toContain(
      '"service":"acme-worker"',
    );
  });

  it("without a configured service OTEL_SERVICE_NAME trimmed is used", () => {
    spyOnOutputs();
    stubEnvironment({ OTEL_SERVICE_NAME: "  svc  " });
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records[0].service).toBe("svc");
  });

  it("without either the scope is the service", () => {
    spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    createLogger("acme").info("i");

    expect(m.records[0].service).toBe("acme");
  });
});

describe("log sinks: failure isolation", () => {
  it("a sink that throws is reported on stderr and the next sink still runs", () => {
    const output = spyOnOutputs();
    const m = memory("m");
    const datadog: LogSink = {
      name: "datadog",
      write() {
        throw new Error("down");
      },
    };
    configureLogging({ sinks: [datadog, m.sink] });

    expect(() => createLogger("acme").info("i")).not.toThrow();

    expect(m.records).toHaveLength(1);
    expect(output.stderr.mock.calls).toEqual([
      ['log sink "datadog" failed: down\n'],
    ]);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("a sink failure is not written through the logger under LOG_FORMAT=json", () => {
    stubEnvironment({ LOG_FORMAT: "json" });
    const output = spyOnOutputs();
    configureLogging({
      sinks: [
        {
          name: "datadog",
          write() {
            throw new Error("down");
          },
        },
      ],
    });

    createLogger("acme").info("i");

    expect(output.stdout.mock.calls).toEqual([
      [
        '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"i","service":"acme"}\n',
      ],
    ]);
    expect(output.stderr.mock.calls).toEqual([
      ['log sink "datadog" failed: down\n'],
    ]);
  });

  it("a rejected promise from write is reported on stderr without an unhandled rejection", async () => {
    const output = spyOnOutputs();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      configureLogging({
        sinks: [
          {
            name: "datadog",
            write: () => Promise.reject(new Error("later")),
          },
        ],
      });

      createLogger("acme").info("i");
      await vi.advanceTimersByTimeAsync(0);
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    expect(output.stderr.mock.calls).toEqual([
      ['log sink "datadog" failed: later\n'],
    ]);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("an async sink does not block the caller", () => {
    spyOnOutputs();
    const received: string[] = [];
    configureLogging({
      sinks: [
        {
          name: "slow",
          write: () =>
            new Promise<void>(() => {
              received.push("started");
            }),
        },
      ],
    });

    createLogger("acme").info("i");

    expect(received).toEqual(["started"]);
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9-]{0,15}$/)])(
    "the failure line names the sink that failed",
    (name) => {
      const output = spyOnOutputs();
      configureLogging({
        sinks: [
          {
            name,
            write() {
              throw new Error("down");
            },
          },
        ],
      });

      createLogger("acme").info("i");

      expect(output.stderr.mock.calls).toEqual([
        [`log sink "${name}" failed: down\n`],
      ]);
      output.stderr.mockClear();
    },
  );
});

describe("log sinks: configuration", () => {
  it("a second configureLogging replaces the first sinks", () => {
    spyOnOutputs();
    const a = memory("a");
    const b = memory("b");
    configureLogging({ sinks: [a.sink] });
    configureLogging({ sinks: [b.sink] });

    createLogger("acme").info("i");

    expect([a.records.length, b.records.length]).toEqual([0, 1]);
  });

  it("configuring an empty list removes every sink", () => {
    spyOnOutputs();
    const a = memory("a");
    configureLogging({ sinks: [a.sink] });
    configureLogging({ sinks: [] });

    createLogger("acme").info("i");

    expect(a.records).toEqual([]);
  });

  it("configuring the same sink again keeps a single delivery", () => {
    spyOnOutputs();
    const a = memory("a");
    configureLogging({ sinks: [a.sink] });
    configureLogging({ sinks: [a.sink] });

    createLogger("acme").info("i");

    expect(a.records).toHaveLength(1);
  });

  it("a second copy of the module shares the configured sinks", async () => {
    spyOnOutputs();
    const m = memory("m");
    configureLogging({ sinks: [m.sink] });

    vi.resetModules();
    const second = await import("../index");
    second.createLogger("acme").info("i");

    expect(m.records).toHaveLength(1);
  });

  it("configuring through a second copy replaces sinks seen by the first", async () => {
    spyOnOutputs();
    const a = memory("a");
    const b = memory("b");
    configureLogging({ sinks: [a.sink] });

    vi.resetModules();
    const second = await import("../index");
    second.configureLogging({ sinks: [b.sink] });
    createLogger("acme").info("i");

    expect([a.records.length, b.records.length]).toEqual([0, 1]);
  });
});

describe("flushLogSinks", () => {
  it("a flush that never resolves is abandoned after the timeout and reported", async () => {
    const output = spyOnOutputs();
    configureLogging({
      sinks: [
        {
          name: "slow",
          write() {},
          flush: () => new Promise<void>(() => undefined),
        },
      ],
    });
    let settled = false;

    const pending = flushLogSinks(100).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;

    expect(settled).toBe(true);
    expect(output.stderr.mock.calls).toEqual([
      ['log sink "slow" flush timed out after 100 ms\n'],
    ]);
  });

  it("calls flush once on a sink that resolves, skips a sink without flush, and stays quiet", async () => {
    const output = spyOnOutputs();
    const flush = vi.fn(() => Promise.resolve());
    configureLogging({
      sinks: [
        { name: "plain", write() {} },
        { name: "buffered", write() {}, flush },
      ],
    });

    await flushLogSinks(100);

    expect(flush).toHaveBeenCalledTimes(1);
    expect(output.stderr).not.toHaveBeenCalled();
  });

  it("a slow sink does not stop a fast one from flushing", async () => {
    spyOnOutputs();
    const flush = vi.fn(() => Promise.resolve());
    configureLogging({
      sinks: [
        {
          name: "slow",
          write() {},
          flush: () => new Promise<void>(() => undefined),
        },
        { name: "fast", write() {}, flush },
      ],
    });

    const pending = flushLogSinks(100);
    await vi.advanceTimersByTimeAsync(100);
    await pending;

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("a flush that rejects does not reject flushLogSinks and the others still flush", async () => {
    spyOnOutputs();
    const flush = vi.fn(() => Promise.resolve());
    configureLogging({
      sinks: [
        {
          name: "bad",
          write() {},
          flush: () => Promise.reject(new Error("boom")),
        },
        { name: "good", write() {}, flush },
      ],
    });

    await expect(flushLogSinks(100)).resolves.toBeUndefined();

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("with no sinks it resolves at once", async () => {
    spyOnOutputs();

    await expect(flushLogSinks(100)).resolves.toBeUndefined();
  });
});

describe("defineLogSink", () => {
  it("returns the sink it was given", () => {
    const sink: LogSink = { name: "datadog", level: "warn", write() {} };

    expect(defineLogSink(sink)).toBe(sink);
  });

  it("rejects a blank name", () => {
    expect(() => defineLogSink({ name: " ", write() {} })).toThrow(
      "log sink name must not be blank",
    );
  });

  it("rejects an empty name", () => {
    expect(() => defineLogSink({ name: "", write() {} })).toThrow(
      "log sink name must not be blank",
    );
  });

  test.prop([fc.stringMatching(/^[ \t\n]{1,6}$/)])(
    "rejects any whitespace-only name",
    (name) => {
      expect(() => defineLogSink({ name, write() {} })).toThrow(
        "log sink name must not be blank",
      );
    },
  );
});
