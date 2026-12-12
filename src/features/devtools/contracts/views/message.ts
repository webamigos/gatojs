export type ViewMessage = {
  key: string;
  values?: Record<string, string | number>;
};

export type RowBadge =
  "ok" | "failed" | "rejected" | "denied" | "allowed" | "truncated";

export function durationLabel(durationMs: unknown): string {
  return typeof durationMs === "number" ? `${Math.round(durationMs)} ms` : "-";
}

export type DataRecord = Record<string, unknown>;

export function isDataRecord(value: unknown): value is DataRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: unknown): DataRecord {
  return isDataRecord(value) ? value : {};
}

export function recordsIn(value: unknown): DataRecord[] {
  return Array.isArray(value) ? value.filter(isDataRecord) : [];
}

export function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
