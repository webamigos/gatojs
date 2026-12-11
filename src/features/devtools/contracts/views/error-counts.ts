import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

export function failedCommandCount(entries: DevtoolsEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.kind === "command" &&
      (entry.data as { success?: unknown } | null)?.success === false,
  ).length;
}
