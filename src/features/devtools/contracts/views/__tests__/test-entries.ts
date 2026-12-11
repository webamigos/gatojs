import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

export function entry(
  seq: number,
  kind: string,
  data: unknown,
  overrides: Partial<DevtoolsEntry> = {},
): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-10T10:00:00.000Z",
    session: "s1",
    requestId: null,
    page: null,
    kind,
    module: null,
    durationMs: null,
    data,
    ...overrides,
  };
}

export function queryEntry(
  seq: number,
  sql: string,
  durationMs: number,
  requestId: string | null = "r1",
): DevtoolsEntry {
  return entry(
    seq,
    "query",
    { sql, durationMs, target: "User" },
    { requestId, durationMs },
  );
}
