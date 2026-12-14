import type { NormalizedAttributes } from "./normalize-attributes";

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogThreshold = LogLevel | "silent";

export type LogFormat = "pretty" | "json" | "none";

export interface LogRecord {
  time: string;
  level: LogLevel;
  message: string;
  service: string;
  attributes: NormalizedAttributes;
  traceId?: string;
  spanId?: string;
}

const THRESHOLDS: readonly LogThreshold[] = [
  "debug",
  "info",
  "warn",
  "error",
  "silent",
];

const FORMATS: readonly LogFormat[] = ["pretty", "json", "none"];

const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "time",
  "level",
  "msg",
  "service",
]);

const PRETTY_TARGET_ENVS: ReadonlySet<string> = new Set(["local", "test"]);

export function resolveLogThreshold(value: string | undefined): LogThreshold {
  const normalized = (value ?? "").trim().toLowerCase();
  return THRESHOLDS.find((threshold) => threshold === normalized) ?? "info";
}

export function resolveLogFormat(
  env: Readonly<Record<string, string | undefined>>,
): LogFormat {
  const explicit = (env.LOG_FORMAT ?? "").trim().toLowerCase();
  const chosen = FORMATS.find((format) => format === explicit);
  if (chosen !== undefined) {
    return chosen;
  }
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    return env.NODE_ENV === "production" ? "none" : "pretty";
  }
  if (env.NODE_ENV !== "production") {
    return "pretty";
  }
  return PRETTY_TARGET_ENVS.has(env.TARGET_ENV ?? "") ? "pretty" : "json";
}

export function formatJsonLine(record: LogRecord): string {
  const line: Record<string, unknown> = {
    time: record.time,
    level: record.level,
    msg: record.message,
    service: record.service,
  };
  for (const [key, value] of Object.entries(record.attributes)) {
    line[RESERVED_KEYS.has(key) ? `attr.${key}` : key] = value;
  }
  if (record.traceId !== undefined) {
    line.trace_id = record.traceId;
  }
  if (record.spanId !== undefined) {
    line.span_id = record.spanId;
  }
  return `${JSON.stringify(line)}\n`;
}
