import { context, trace, TraceFlags } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createLogger } from "../index";

const exporter = new InMemoryLogRecordExporter();
const provider = new LoggerProvider({
  processors: [new SimpleLogRecordProcessor({ exporter })],
});

const ENDPOINT = "http://127.0.0.1:4318";
const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const SPAN_ID = "b7ad6b7169203331";

function spyOnOutputs() {
  return {
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    stdout: vi.spyOn(process.stdout, "write").mockImplementation(() => true),
    stderr: vi.spyOn(process.stderr, "write").mockImplementation(() => true),
  };
}

function stdoutLines(output: ReturnType<typeof spyOnOutputs>): string[] {
  return output.stdout.mock.calls.map((call) => String(call[0]));
}

async function finishedRecords() {
  await provider.forceFlush();
  return exporter.getFinishedLogRecords();
}

function stubEnvironment(values: Record<string, string | undefined>) {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TARGET_ENV", undefined);
  vi.stubEnv("LOG_FORMAT", undefined);
  vi.stubEnv("LOG_LEVEL", undefined);
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value);
  }
}

beforeAll(() => {
  logs.setGlobalLoggerProvider(provider);
});

afterAll(async () => {
  logs.disable();
  await provider.shutdown();
});

beforeEach(() => {
  exporter.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createLogger: JSON lines on stdout", () => {
  it("production writes one JSON line to stdout and nothing to the console", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").info("worker check passed", { queue: "mail" });

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"worker check passed","service":"acme","queue":"mail"}\n',
    ]);
    expect(output.log).not.toHaveBeenCalled();
  });

  it("warn and error go to stdout, never to stderr or the console", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.warn("w");
    logger.error("e");

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"warn","msg":"w","service":"acme"}\n',
      '{"time":"2026-12-14T10:00:00.000Z","level":"error","msg":"e","service":"acme"}\n',
    ]);
    expect(output.stderr).not.toHaveBeenCalled();
    expect(output.warn).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
  });

  it("attributes named msg, level and time get the attr. prefix", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").info("m", { msg: "x", level: "y", time: "z" });

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"m","service":"acme","attr.msg":"x","attr.level":"y","attr.time":"z"}\n',
    ]);
  });

  it("an Error attribute is split into type, message and stacktrace", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").error("failed", { error: new TypeError("boom") });

    const parsed = JSON.parse(stdoutLines(output)[0]);
    expect(parsed["error.type"]).toBe("TypeError");
    expect(parsed["error.message"]).toBe("boom");
    expect(parsed["error.stacktrace"].startsWith("TypeError: boom")).toBe(true);
    expect(parsed.level).toBe("error");
  });

  it("null attributes are dropped from the line", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").info("m", { a: null, b: 1 });

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"m","service":"acme","b":1}\n',
    ]);
  });

  it("an active span adds trace_id and span_id at the end of the line", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();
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

    expect(stdoutLines(output)).toEqual([
      `{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"t","service":"acme","trace_id":"${TRACE_ID}","span_id":"${SPAN_ID}"}\n`,
    ]);
  });

  it("without an active span the line has no trace fields", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").info("t");

    expect(stdoutLines(output)[0]).not.toContain("trace_id");
    expect(stdoutLines(output)[0]).not.toContain("span_id");
  });

  it("OTEL_SERVICE_NAME, trimmed, becomes the service field", () => {
    stubEnvironment({ NODE_ENV: "production", OTEL_SERVICE_NAME: " shop " });
    const output = spyOnOutputs();

    createLogger("acme").info("m");

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"m","service":"shop"}\n',
    ]);
  });

  it("a blank OTEL_SERVICE_NAME falls back to the scope", () => {
    stubEnvironment({ NODE_ENV: "production", OTEL_SERVICE_NAME: "   " });
    const output = spyOnOutputs();

    createLogger("acme").info("m");

    expect(JSON.parse(stdoutLines(output)[0]).service).toBe("acme");
  });

  it("TARGET_ENV=staging in production still writes JSON", () => {
    stubEnvironment({ NODE_ENV: "production", TARGET_ENV: "staging" });
    const output = spyOnOutputs();

    createLogger("acme").info("m");

    expect(output.stdout).toHaveBeenCalledTimes(1);
    expect(output.log).not.toHaveBeenCalled();
  });

  it("LOG_FORMAT=json forces JSON in development", () => {
    stubEnvironment({ NODE_ENV: "development", LOG_FORMAT: "json" });
    const output = spyOnOutputs();

    createLogger("acme").info("m");

    expect(output.stdout).toHaveBeenCalledTimes(1);
    expect(output.log).not.toHaveBeenCalled();
  });
});

describe("createLogger: levels", () => {
  it("production default threshold is info: debug writes nothing", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();

    createLogger("acme").debug("x");

    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("LOG_LEVEL=debug lets debug through", () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "debug" });
    const output = spyOnOutputs();

    createLogger("acme").debug("x");

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"debug","msg":"x","service":"acme"}\n',
    ]);
  });

  it("LOG_LEVEL is trimmed and case-insensitive", () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: " WARN " });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.info("a");
    expect(output.stdout).not.toHaveBeenCalled();

    logger.warn("b");
    expect(output.stdout).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stdoutLines(output)[0]).level).toBe("warn");
  });

  it("LOG_LEVEL=error drops warn and keeps error", () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "error" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.warn("w");
    logger.error("e");

    expect(stdoutLines(output).map((line) => JSON.parse(line).msg)).toEqual([
      "e",
    ]);
  });

  it("LOG_LEVEL=silent writes nothing and exports nothing, even for error", async () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "silent" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");

    expect(output.stdout).not.toHaveBeenCalled();
    expect(output.log).not.toHaveBeenCalled();
    expect(output.warn).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
    expect(await finishedRecords()).toHaveLength(0);
  });

  it("LOG_LEVEL=warn exports only records at or above warn", async () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "warn" });
    spyOnOutputs();
    const logger = createLogger("acme");

    logger.debug("d");
    logger.info("a");
    expect(await finishedRecords()).toHaveLength(0);

    logger.warn("b");
    const records = await finishedRecords();
    expect(records).toHaveLength(1);
    expect(records[0].severityText).toBe("WARN");
    expect(records[0].severityNumber).toBe(SeverityNumber.WARN);
    expect(records[0].body).toBe("b");
  });

  it("an unknown LOG_LEVEL behaves as info", () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "verbose" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.debug("d");
    expect(output.stdout).not.toHaveBeenCalled();

    logger.info("i");
    expect(output.stdout).toHaveBeenCalledTimes(1);
  });

  it("the threshold applies to pretty output too", () => {
    stubEnvironment({ NODE_ENV: "development", LOG_LEVEL: "warn" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.info("a");
    logger.warn("b");
    logger.error("c");

    expect(output.log).not.toHaveBeenCalled();
    expect(output.warn.mock.calls).toEqual([["[WARN] b"]]);
    expect(output.error.mock.calls).toEqual([["[ERROR] c"]]);
  });

  it("LOG_LEVEL is read at call time", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.debug("before");
    vi.stubEnv("LOG_LEVEL", "debug");
    logger.debug("after");

    expect(stdoutLines(output).map((line) => JSON.parse(line).msg)).toEqual([
      "after",
    ]);
  });

  it("NODE_ENV and the endpoint are read at call time", () => {
    stubEnvironment({ NODE_ENV: "development" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    vi.stubEnv("NODE_ENV", "production");
    logger.info("a");

    expect(output.stdout).toHaveBeenCalledTimes(1);
    expect(output.log).not.toHaveBeenCalled();
  });

  it("a throwing redact hook is not reached below the threshold", async () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "warn" });
    const output = spyOnOutputs();
    const logger = createLogger("acme", {
      redact: () => {
        throw new Error("redact must not run");
      },
    });

    expect(() => logger.info("x")).not.toThrow();
    expect(output.stdout).not.toHaveBeenCalled();
    expect(await finishedRecords()).toHaveLength(0);
  });
});

describe("createLogger: OpenTelemetry records", () => {
  it("an OTLP endpoint in production drops stdout and still emits the record", async () => {
    stubEnvironment({
      NODE_ENV: "production",
      OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
    });
    const output = spyOnOutputs();

    createLogger("acme").info("a");

    expect(output.stdout).not.toHaveBeenCalled();
    expect(output.log).not.toHaveBeenCalled();
    expect(await finishedRecords()).toHaveLength(1);
  });

  it("LOG_FORMAT=json with an endpoint writes the line and emits the record", async () => {
    stubEnvironment({
      NODE_ENV: "production",
      OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      LOG_FORMAT: "json",
    });
    const output = spyOnOutputs();

    createLogger("acme").info("a");

    expect(output.stdout).toHaveBeenCalledTimes(1);
    expect(await finishedRecords()).toHaveLength(1);
  });

  it("LOG_FORMAT=none still emits the record", async () => {
    stubEnvironment({ NODE_ENV: "development", LOG_FORMAT: "none" });
    spyOnOutputs();

    createLogger("acme").error("e");

    const records = await finishedRecords();
    expect(records).toHaveLength(1);
    expect(records[0].severityText).toBe("ERROR");
    expect(records[0].body).toBe("e");
  });

  it("emits severity, body, normalized attributes and scope for every level", async () => {
    stubEnvironment({ NODE_ENV: "production", LOG_LEVEL: "debug" });
    spyOnOutputs();
    const logger = createLogger("billing");

    logger.debug("d", { n: 1 });
    logger.info("i");
    logger.warn("w");
    logger.error("e", { gone: null, text: "t" });

    const records = await finishedRecords();
    expect(records.map((record) => record.severityText)).toEqual([
      "DEBUG",
      "INFO",
      "WARN",
      "ERROR",
    ]);
    expect(records.map((record) => record.severityNumber)).toEqual([
      SeverityNumber.DEBUG,
      SeverityNumber.INFO,
      SeverityNumber.WARN,
      SeverityNumber.ERROR,
    ]);
    expect(records.map((record) => record.body)).toEqual(["d", "i", "w", "e"]);
    expect(records[0].attributes).toStrictEqual({ n: 1 });
    expect(records[1].attributes).toStrictEqual({});
    expect(records[3].attributes).toStrictEqual({ text: "t" });
    expect(
      records.every((record) => record.instrumentationScope.name === "billing"),
    ).toBe(true);
  });
});

describe("createLogger: pretty output", () => {
  it("development prints [INFO] with the attributes object as-is and no stdout", () => {
    stubEnvironment({ NODE_ENV: "development" });
    const output = spyOnOutputs();
    const attributes = { a: 1 };

    createLogger("acme").info("hello", attributes);

    expect(output.log).toHaveBeenCalledTimes(1);
    expect(output.log.mock.calls[0]).toHaveLength(2);
    expect(output.log.mock.calls[0][0]).toBe("[INFO] hello");
    expect(output.log.mock.calls[0][1]).toBe(attributes);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("development with an OTLP endpoint still prints to the console", () => {
    stubEnvironment({
      NODE_ENV: "development",
      OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
    });
    const output = spyOnOutputs();

    createLogger("acme").info("hello");

    expect(output.log.mock.calls).toEqual([["[INFO] hello"]]);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("each level uses its console method and prefix", () => {
    stubEnvironment({ NODE_ENV: "development", LOG_LEVEL: "debug" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");

    expect(output.log.mock.calls).toEqual([["[DEBUG] d"], ["[INFO] i"]]);
    expect(output.warn.mock.calls).toEqual([["[WARN] w"]]);
    expect(output.error.mock.calls).toEqual([["[ERROR] e"]]);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("NODE_ENV=production with TARGET_ENV=test is pretty", () => {
    stubEnvironment({ NODE_ENV: "production", TARGET_ENV: "test" });
    const output = spyOnOutputs();

    createLogger("acme").info("hello");

    expect(output.log.mock.calls).toEqual([["[INFO] hello"]]);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("NODE_ENV=production with TARGET_ENV=local is pretty", () => {
    stubEnvironment({ NODE_ENV: "production", TARGET_ENV: "local" });
    const output = spyOnOutputs();

    createLogger("acme").info("hello");

    expect(output.log.mock.calls).toEqual([["[INFO] hello"]]);
  });

  it("NODE_ENV=test is pretty", () => {
    stubEnvironment({ NODE_ENV: "test" });
    const output = spyOnOutputs();

    createLogger("acme").warn("careful");

    expect(output.warn.mock.calls).toEqual([["[WARN] careful"]]);
  });

  it("LOG_FORMAT=pretty forces the console in production", () => {
    stubEnvironment({ NODE_ENV: "production", LOG_FORMAT: "pretty" });
    const output = spyOnOutputs();

    createLogger("acme").info("hello");

    expect(output.log.mock.calls).toEqual([["[INFO] hello"]]);
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("LOG_FORMAT=none prints nothing at any level", () => {
    stubEnvironment({ NODE_ENV: "development", LOG_FORMAT: "none" });
    const output = spyOnOutputs();
    const logger = createLogger("acme");

    logger.info("i");
    logger.warn("w");
    logger.error("e");

    expect(output.log).not.toHaveBeenCalled();
    expect(output.warn).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("an empty OTLP endpoint counts as unset in production", () => {
    stubEnvironment({
      NODE_ENV: "production",
      OTEL_EXPORTER_OTLP_ENDPOINT: "",
    });
    const output = spyOnOutputs();

    createLogger("acme").info("hello");

    expect(output.stdout).toHaveBeenCalledTimes(1);
  });
});

describe("createLogger: redact hook", () => {
  it("the hook output reaches the JSON line and the OTel record", async () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();
    const logger = createLogger("acme", {
      redact: () => ({ message: "R", attributes: { k: "v" } }),
    });

    logger.info("raw", { k: "secret" });

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"R","service":"acme","k":"v"}\n',
    ]);
    const records = await finishedRecords();
    expect(records).toHaveLength(1);
    expect(records[0].body).toBe("R");
    expect(records[0].attributes).toStrictEqual({ k: "v" });
  });

  it("the hook receives the raw message and attributes", () => {
    stubEnvironment({ NODE_ENV: "production" });
    const output = spyOnOutputs();
    const logger = createLogger("acme", {
      redact: (message, attributes) => ({
        message: message.toUpperCase(),
        attributes: { ...attributes, extra: 1 },
      }),
    });

    logger.info("raw", { k: "v" });

    expect(stdoutLines(output)).toEqual([
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"RAW","service":"acme","k":"v","extra":1}\n',
    ]);
  });

  it("the hook output reaches the pretty console line", () => {
    stubEnvironment({ NODE_ENV: "development" });
    const output = spyOnOutputs();
    const logger = createLogger("acme", {
      redact: () => ({ message: "R", attributes: { k: "v" } }),
    });

    logger.info("raw", { k: "secret" });

    expect(output.log.mock.calls).toEqual([["[INFO] R", { k: "v" }]]);
  });

  it("attributes undefined from the hook print a bare line", () => {
    stubEnvironment({ NODE_ENV: "development" });
    const output = spyOnOutputs();
    const logger = createLogger("acme", {
      redact: () => ({ message: "R", attributes: undefined }),
    });

    logger.info("raw", { k: "secret" });

    expect(output.log.mock.calls).toEqual([["[INFO] R"]]);
  });
});
