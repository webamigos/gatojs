export {
  normalizeAttributes,
  type AttributeValue,
  type NormalizedAttributes,
} from "./normalize-attributes";
export {
  createLogger,
  type LogAttributes,
  type CreateLoggerOptions,
  type Logger,
  type LogMethod,
} from "./create-logger";
export { createTelemetry, type Telemetry } from "./create-telemetry";
export { activeTraceContext, type TraceCarrier } from "./active-trace-context";
export {
  formatJsonLine,
  resolveLogFormat,
  resolveLogThreshold,
  type LogFormat,
  type LogLevel,
  type LogRecord,
  type LogThreshold,
} from "./log-output";
export {
  configureLogging,
  defineLogSink,
  flushLogSinks,
  installedLogging,
  type ConfigureLoggingOptions,
  type LogSink,
} from "./log-sinks";
