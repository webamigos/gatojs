// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogging, type LogRecord } from "@gatojs/observability";
import {
  defineLogSink,
  logger,
  configureLogRedaction,
  type LogSink,
  type LogRecord as ReexportedLogRecord,
} from "@/shared/lib/logger";
import { installLogging } from "@/shared/lib/logging-setup";

vi.mock("@/shared/config/project", () => ({
  project: { name: "Fixture App", slug: "fixture-app" },
}));

const TIME = "2026-12-14T10:00:00.000Z";

function memorySink(name = "memory"): LogSink & { records: LogRecord[] } {
  const records: LogRecord[] = [];
  return {
    name,
    records,
    write(record) {
      records.push(record);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(TIME));
  vi.stubEnv("LOG_LEVEL", "debug");
  vi.stubEnv("LOG_FORMAT", "none");
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
});

afterEach(() => {
  configureLogging({});
  configureLogRedaction({ keys: [] });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("installLogging: redaction keys from the config", () => {
  it("masks an attribute named in logging.redactKeys before it reaches a sink", () => {
    const sink = memorySink();

    installLogging({
      sinks: [sink],
      config: { logging: { redactKeys: ["iban"] } },
    });
    logger.info("pay", { iban: "PL61", amount: 5 });

    expect(sink.records).toEqual([
      {
        time: TIME,
        level: "info",
        message: "pay",
        service: "fixture-app",
        attributes: { iban: "[REDACTED]", amount: 5 },
      },
    ]);
  });

  it("matches the configured key regardless of case and separators", () => {
    const sink = memorySink();

    installLogging({
      sinks: [sink],
      config: { logging: { redactKeys: ["vatId"] } },
    });
    logger.info("invoice", { VAT_ID: "PL123" });

    expect(sink.records[0].attributes).toEqual({ VAT_ID: "[REDACTED]" });
  });

  it("leaves the attribute readable when the config names no keys", () => {
    const sink = memorySink();

    installLogging({ sinks: [sink], config: {} });
    logger.info("pay", { iban: "PL61" });

    expect(sink.records[0].attributes).toEqual({ iban: "PL61" });
  });

  it("replaces the keys of an earlier call instead of adding to them", () => {
    const sink = memorySink();

    installLogging({
      sinks: [sink],
      config: { logging: { redactKeys: ["iban"] } },
    });
    installLogging({ sinks: [sink], config: { logging: { redactKeys: [] } } });
    logger.info("pay", { iban: "PL61" });

    expect(sink.records[0].attributes).toEqual({ iban: "PL61" });
  });

  it("still masks the core sensitive keys", () => {
    const sink = memorySink();

    installLogging({
      sinks: [sink],
      config: { logging: { redactKeys: ["iban"] } },
    });
    logger.info("login", { password: "hunter2" });

    expect(sink.records[0].attributes).toEqual({ password: "[REDACTED]" });
  });
});

describe("installLogging: service", () => {
  it("stamps the given service on every record", () => {
    const sink = memorySink();

    installLogging({
      sinks: [sink],
      config: {},
      service: "gato-project-worker",
    });
    logger.warn("w");

    expect(sink.records.map((record) => record.service)).toEqual([
      "gato-project-worker",
    ]);
  });

  it("falls back to the project slug without a service", () => {
    const sink = memorySink();

    installLogging({ sinks: [sink], config: {} });
    logger.warn("w");

    expect(sink.records[0].service).toBe("fixture-app");
  });
});

describe("installLogging: sinks", () => {
  it("delivers to every installed sink", () => {
    const first = memorySink("first");
    const second = memorySink("second");

    installLogging({ sinks: [first, second], config: {} });
    logger.error("boom", { code: 7 });

    expect(first.records).toHaveLength(1);
    expect(second.records).toHaveLength(1);
  });

  it("replaces the sinks of an earlier call", () => {
    const old = memorySink("old");
    const current = memorySink("current");

    installLogging({ sinks: [old], config: {} });
    installLogging({ sinks: [current], config: {} });
    logger.info("once");

    expect(old.records).toEqual([]);
    expect(current.records).toHaveLength(1);
  });

  it("reports a sink that throws on stderr and still reaches the other sinks", () => {
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    const healthy = memorySink("healthy");
    const broken: LogSink = {
      name: "broken",
      write() {
        throw new Error("disk full");
      },
    };

    installLogging({ sinks: [broken, healthy], config: {} });
    expect(() => logger.info("hello")).not.toThrow();

    expect(stderr).toHaveBeenCalledWith(
      'log sink "broken" failed: disk full\n',
    );
    expect(healthy.records).toHaveLength(1);
  });

  it("does not deliver a record below LOG_LEVEL", () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    const sink = memorySink();

    installLogging({ sinks: [sink], config: {} });
    logger.info("quiet");
    logger.warn("loud");

    expect(sink.records.map((record) => record.message)).toEqual(["loud"]);
  });
});

describe("@/shared/lib/logger sink API", () => {
  it("re-exports defineLogSink, which rejects a blank name", () => {
    expect(() => defineLogSink({ name: " ", write: () => undefined })).toThrow(
      "log sink name must not be blank",
    );
  });

  it("re-exports the LogRecord type", () => {
    const record: ReexportedLogRecord = {
      time: TIME,
      level: "info",
      message: "m",
      service: "s",
      attributes: {},
    };
    expect(record.level).toBe("info");
  });
});
