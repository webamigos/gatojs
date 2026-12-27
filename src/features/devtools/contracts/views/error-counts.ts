import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

const FIRST_SERVER_ERROR = 500;

export function failedCommandCount(entries: DevtoolsEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.kind === "command" &&
      (entry.data as { success?: unknown } | null)?.success === false,
  ).length;
}

export function failedRequestCount(entries: DevtoolsEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.kind === "request" &&
      Number((entry.data as { status?: unknown } | null)?.status) >=
        FIRST_SERVER_ERROR,
  ).length;
}
