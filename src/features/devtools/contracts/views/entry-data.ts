import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

export function hasRecordData(entry: DevtoolsEntry): boolean {
  return typeof entry.data === "object" && entry.data !== null;
}

export function dataOf<T>(entry: DevtoolsEntry): T {
  return entry.data as T;
}

export function formatDuration(durationMs: number | null): string | null {
  return durationMs === null ? null : `${Math.round(durationMs)} ms`;
}

export function newestFirst<T extends { seq: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.seq - a.seq);
}
