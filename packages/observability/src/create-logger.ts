import { logs, SeverityNumber } from "@opentelemetry/api-logs";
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

const CONSOLE_LEVELS: Record<string, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

function printsAtSeverity(severity: SeverityNumber): boolean {
  const level = process.env.LOG_LEVEL;
  if (level === "silent") {
    return false;
  }
  const threshold =
    level !== undefined && Object.hasOwn(CONSOLE_LEVELS, level)
      ? CONSOLE_LEVELS[level]
      : undefined;
  return threshold === undefined || severity >= threshold;
}

export function createLogger(scope: string): Logger {
  const otelLogger = logs.getLogger(scope);
  const isDev = process.env.NODE_ENV !== "production";
  const hasOtlpEndpoint = Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);
  const printsToConsole = isDev && !hasOtlpEndpoint;

  function emit(
    severity: SeverityNumber,
    severityText: string,
    message: string,
    attributes?: LogAttributes,
  ) {
    otelLogger.emit({
      severityNumber: severity,
      severityText,
      body: message,
      attributes: normalizeAttributes(attributes),
    });

    if (printsToConsole && printsAtSeverity(severity)) {
      consoleMethodFor(severity)(
        `[${severityText}] ${message}`,
        ...(attributes !== undefined ? [attributes] : []),
      );
    }
  }

  return {
    debug: (message, attributes) =>
      emit(SeverityNumber.DEBUG, "DEBUG", message, attributes),
    info: (message, attributes) =>
      emit(SeverityNumber.INFO, "INFO", message, attributes),
    warn: (message, attributes) =>
      emit(SeverityNumber.WARN, "WARN", message, attributes),
    error: (message, attributes) =>
      emit(SeverityNumber.ERROR, "ERROR", message, attributes),
  };
}
