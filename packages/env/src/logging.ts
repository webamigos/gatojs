import { z } from "zod";
import { blankAsUndefined } from "./fragments";

export const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
export const LOG_FORMATS = ["pretty", "json", "none"] as const;

const LOG_LEVEL_MESSAGE = `must be one of ${LOG_LEVELS.join(", ")}`;
const LOG_FORMAT_MESSAGE = `must be one of ${LOG_FORMATS.join(", ")}`;

function lowercased(value: string): string {
  return value.trim().toLowerCase();
}

export function logLevelField() {
  return blankAsUndefined(
    z
      .string()
      .transform(lowercased)
      .pipe(z.enum(LOG_LEVELS, { error: LOG_LEVEL_MESSAGE }))
      .optional(),
  );
}

export function logFormatField() {
  return blankAsUndefined(
    z
      .string()
      .transform(lowercased)
      .pipe(z.enum(LOG_FORMATS, { error: LOG_FORMAT_MESSAGE }))
      .optional(),
  );
}

export function loggingWarnings(env: {
  LOG_FORMAT?: string;
  OTEL_EXPORTER_OTLP_ENDPOINT?: string;
}): string[] {
  const endpointMissing = (env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "").trim() === "";
  if (env.LOG_FORMAT === "none" && endpointMissing) {
    return [
      "LOG_FORMAT=none without OTEL_EXPORTER_OTLP_ENDPOINT: logger output is dropped",
    ];
  }
  return [];
}
