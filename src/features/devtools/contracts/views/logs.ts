import type { DevtoolsEntry, LogEntryData } from "@/shared/lib/devtools/kinds";
import { redact } from "@/shared/lib/redaction/redact";
import { dataOf, hasRecordData, newestFirst } from "./entry-data";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const DEFAULT_LOG_LEVEL: LogLevel = "debug";

export interface LogRow {
  seq: number;
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown>;
  attributesText: string | null;
  tone: "default" | "warning" | "error";
}

export function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

function toneOf(level: LogLevel): LogRow["tone"] {
  if (level === "error") {
    return "error";
  }
  return level === "warn" ? "warning" : "default";
}

const ESCAPE_SEQUENCE = /\\(.)/g;

function jsonWithLineBreaks(value: unknown): string {
  return JSON.stringify(value).replace(ESCAPE_SEQUENCE, (sequence, letter) =>
    letter === "n" ? "\n" : sequence,
  );
}

export function logRow(entry: DevtoolsEntry): LogRow {
  const data = dataOf<LogEntryData>(entry);
  const attributes = redact(data.attributes ?? {}) as Record<string, unknown>;
  return {
    seq: entry.seq,
    level: data.level,
    message: data.message,
    attributes,
    attributesText:
      Object.keys(attributes).length === 0
        ? null
        : jsonWithLineBreaks(attributes),
    tone: toneOf(data.level),
  };
}

export function logRows(entries: DevtoolsEntry[], minimum: LogLevel): LogRow[] {
  const floor = LOG_LEVELS.indexOf(minimum);
  return newestFirst(
    entries
      .filter(
        (entry) =>
          hasRecordData(entry) &&
          typeof dataOf<LogEntryData>(entry).message === "string" &&
          LOG_LEVELS.indexOf(dataOf<LogEntryData>(entry).level) >= floor,
      )
      .map(logRow),
  );
}
