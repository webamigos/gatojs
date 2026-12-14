// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogging, type LogRecord } from "@gatojs/observability";
import { project } from "@/shared/config/project";
import { logger } from "@/shared/lib/logger";
import { captureLogs } from "../logs";

const TIME = "2026-12-14T10:00:00.000Z";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(TIME));
  vi.stubEnv("LOG_LEVEL", "silent");
  vi.stubEnv("LOG_FORMAT", "none");
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
});

afterEach(() => {
  configureLogging({});
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("captureLogs", () => {
  it("records an entry even though the suite runs with LOG_LEVEL=silent", () => {
    const capture = captureLogs();

    logger.warn("w", { a: 1 });
    capture.restore();

    expect(capture.records).toEqual([
      {
        time: TIME,
        level: "warn",
        message: "w",
        service: project.slug,
        attributes: { a: 1 },
      },
    ]);
  });

  it("records debug by default", () => {
    const capture = captureLogs();

    logger.debug("d");
    capture.restore();

    expect(capture.records.map((record) => record.level)).toEqual(["debug"]);
  });

  it("honours the level option", () => {
    const capture = captureLogs({ level: "error" });

    logger.warn("w");
    logger.error("e");
    capture.restore();

    expect(capture.records.map((record) => record.message)).toEqual(["e"]);
  });

  it("puts LOG_LEVEL back on restore", () => {
    const capture = captureLogs();
    expect(process.env.LOG_LEVEL).toBe("debug");

    capture.restore();

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("stops recording on restore", () => {
    const capture = captureLogs();
    capture.restore();

    vi.stubEnv("LOG_LEVEL", "debug");
    logger.error("after");

    expect(capture.records).toEqual([]);
  });

  it("puts the previously installed sinks back on restore", () => {
    const previous: LogRecord[] = [];
    configureLogging({
      sinks: [
        { name: "previous", write: (record) => void previous.push(record) },
      ],
    });
    const capture = captureLogs();

    logger.info("during");
    capture.restore();
    vi.stubEnv("LOG_LEVEL", "debug");
    logger.info("after");

    expect(capture.records.map((record) => record.message)).toEqual(["during"]);
    expect(previous.map((record) => record.message)).toEqual(["after"]);
  });
});
