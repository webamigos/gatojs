import { context, isSpanContextValid, trace } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import {
  formatJsonLine,
  resolveLogFormat,
  resolveLogThreshold,
  type LogLevel,
} from "./log-output";
import { normalizeAttributes } from "./normalize-attributes";

export type LogAttributes = Record<string, unknown>;

export type LogMethod = (message: string, attributes?: LogAttributes) => void;

export interface Logger {
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
}

function consoleMethodFor(severity: SeverityNumber) {
  if (severity >= SeverityNumber.ERROR) {
    // eslint-disable-next-line no-console -- the logger prints to the console in development
    return console.error;
  }
  if (severity >= SeverityNumber.WARN) {
    // eslint-disable-next-line no-console -- the logger prints to the console in development
    return console.warn;
  }
  // eslint-disable-next-line no-console -- the logger prints to the console in development
  return console.log;
}

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function passesThreshold(level: LogLevel): boolean {
  const threshold = resolveLogThreshold(process.env.LOG_LEVEL);
  return threshold !== "silent" && LEVEL_RANK[level] >= LEVEL_RANK[threshold];
}

function activeSpanIds(): { traceId?: string; spanId?: string } {
  const spanContext = trace.getSpanContext(context.active());
  if (spanContext === undefined || !isSpanContextValid(spanContext)) {
    return {};
  }
  return { traceId: spanContext.traceId, spanId: spanContext.spanId };
}

export interface CreateLoggerOptions {
  redact?: (
    message: string,
    attributes: LogAttributes | undefined,
  ) => { message: string; attributes: LogAttributes | undefined };
}

const SEVERITIES: Record<LogLevel, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

export function createLogger(
  scope: string,
  options: CreateLoggerOptions = {},
): Logger {
  const otelLogger = logs.getLogger(scope);

  function emit(
    level: LogLevel,
    rawMessage: string,
    rawAttributes?: LogAttributes,
  ) {
    if (!passesThreshold(level)) {
      return;
    }
    const { message, attributes } = options.redact
      ? options.redact(rawMessage, rawAttributes)
      : { message: rawMessage, attributes: rawAttributes };
    const severity = SEVERITIES[level];
    const severityText = level.toUpperCase();
    const normalized = normalizeAttributes(attributes);

    otelLogger.emit({
      severityNumber: severity,
      severityText,
      body: message,
      attributes: normalized,
    });

    const format = resolveLogFormat(process.env);
    if (format === "json") {
      const service = process.env.OTEL_SERVICE_NAME?.trim() || scope;
      process.stdout.write(
        formatJsonLine({
          time: new Date().toISOString(),
          level,
          message,
          service,
          attributes: normalized,
          ...activeSpanIds(),
        }),
      );
    } else if (format === "pretty") {
      consoleMethodFor(severity)(
        `[${severityText}] ${message}`,
        ...(attributes !== undefined ? [attributes] : []),
      );
    }
  }

  return {
    debug: (message, attributes) => emit("debug", message, attributes),
    info: (message, attributes) => emit("info", message, attributes),
    warn: (message, attributes) => emit("warn", message, attributes),
    error: (message, attributes) => emit("error", message, attributes),
  };
}
