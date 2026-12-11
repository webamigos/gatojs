export type ViewMessage = {
  key: string;
  values?: Record<string, string | number>;
};

export type RowBadge = "ok" | "failed" | "rejected" | "denied" | "allowed";

export function durationLabel(durationMs: number | null): string {
  return durationMs === null ? "-" : `${Math.round(durationMs)} ms`;
}
