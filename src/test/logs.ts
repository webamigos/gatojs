import {
  configureLogging,
  installedLogging,
  type LogLevel,
  type LogRecord,
} from "@gatojs/observability";

export interface LogCapture {
  records: LogRecord[];
  restore(): void;
}

export function captureLogs(options: { level?: LogLevel } = {}): LogCapture {
  const previous = installedLogging();
  const previousLevel = process.env.LOG_LEVEL;
  const records: LogRecord[] = [];

  configureLogging({
    service: previous.service,
    sinks: [
      {
        name: "capture",
        write(record) {
          records.push(record);
        },
      },
    ],
  });
  process.env.LOG_LEVEL = options.level ?? "debug";

  return {
    records,
    restore() {
      configureLogging(previous);
      if (previousLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLevel;
      }
    },
  };
}
