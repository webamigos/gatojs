import type {
  DevtoolsEntry,
  ServiceCallEntryData,
} from "@/shared/lib/devtools/kinds";

export type ServiceRow = ServiceCallEntryData & { seq: number };

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isServiceCallData(value: unknown): value is ServiceCallEntryData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const data = value as Record<string, unknown>;
  return (
    typeof data.service === "string" &&
    typeof data.method === "string" &&
    typeof data.path === "string" &&
    (data.status === null || typeof data.status === "number") &&
    isNullableString(data.code) &&
    isNullableString(data.problem) &&
    typeof data.attempts === "number" &&
    typeof data.durationMs === "number" &&
    isNullableString(data.requestId) &&
    isNullableString(data.organizationId) &&
    isNullableString(data.actorUserId)
  );
}

export function buildServiceRows(
  entries: readonly DevtoolsEntry[],
): ServiceRow[] {
  return entries
    .flatMap((entry) =>
      isServiceCallData(entry.data) ? [{ ...entry.data, seq: entry.seq }] : [],
    )
    .sort((a, b) => b.seq - a.seq);
}
