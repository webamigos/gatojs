import { context, isSpanContextValid, trace } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import {
  formatJsonLine,
  resolveLogFormat,
  resolveLogThreshold,
  type LogLevel,
  type LogRecord,
} from "./log-output";
import {
  configuredService,
  deliverToSinks,
  hasLogSinks,
  levelPasses,
} from "./log-sinks";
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

function passesThreshold(level: LogLevel): boolean {
  const threshold = resolveLogThreshold(process.env.LOG_LEVEL);
  return threshold !== "silent" && levelPasses(level, threshold);
}

function activeSpanIds(): { traceId?: string; spanId?: string } {
  const spanContext = trace.getSpanContext(context.active());
  if (spanContext === undefined || !isSpanContextValid(spanContext)) {
    return {};
  }
  return { traceId: spanContext.traceId, spanId: spanContext.spanId };
}

function resolveService(scope: string): string {
  return configuredService() || process.env.OTEL_SERVICE_NAME?.trim() || scope;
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
    const sinksConfigured = hasLogSinks();
    if (format === "json" || sinksConfigured) {
      const record: LogRecord = {
        time: new Date().toISOString(),
        level,
        message,
        service: resolveService(scope),
        attributes: normalized,
        ...activeSpanIds(),
      };
      if (format === "json") {
        process.stdout.write(formatJsonLine(record));
      }
      if (sinksConfigured) {
        deliverToSinks(record);
      }
    }
    if (format === "pretty") {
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
