import type {
  DevtoolsEntry,
  QueryEntryData,
  TenantScopeEntryData,
} from "@/shared/lib/devtools/kinds";
import {
  SLOW_QUERY_MS,
  normalizeSqlShape,
  queryHints,
  type QueryHint,
} from "../query-hints";
import {
  dataOf,
  formatDuration,
  hasRecordData,
  newestFirst,
} from "./entry-data";

export type DatabaseBadge =
  "possible-n-plus-one" | "slow" | "refused" | "bypass" | "warned";

export interface DatabaseRow {
  seq: number;
  title: string;
  sql: string | null;
  duration: string | null;
  detail: string | null;
  badges: DatabaseBadge[];
  tone: "default" | "error";
}

function isRepeatedShape(
  hints: QueryHint[],
  requestId: string | null,
  sql: string,
): boolean {
  const shape = normalizeSqlShape(sql);
  return hints.some(
    (hint) =>
      hint.kind === "possible-n-plus-one" &&
      hint.requestId === requestId &&
      hint.shape === shape,
  );
}

function tenantScopeRow(entry: DevtoolsEntry): DatabaseRow {
  const data = dataOf<TenantScopeEntryData>(entry);
  return {
    seq: entry.seq,
    title: `${data.model}.${data.operation}`,
    sql: null,
    duration: null,
    detail: data.reason,
    badges: [data.outcome],
    tone: data.outcome === "refused" ? "error" : "default",
  };
}

function sqlRow(entry: DevtoolsEntry, hints: QueryHint[]): DatabaseRow {
  const data = dataOf<QueryEntryData>(entry);
  const badges: DatabaseBadge[] = [];
  if (isRepeatedShape(hints, entry.requestId, data.sql)) {
    badges.push("possible-n-plus-one");
  }
  if (data.durationMs > SLOW_QUERY_MS) {
    badges.push("slow");
  }
  return {
    seq: entry.seq,
    title: data.sql,
    sql: data.sql,
    duration: formatDuration(data.durationMs),
    detail: null,
    badges,
    tone: "default",
  };
}

export function queryRow(
  entry: DevtoolsEntry,
  hints: QueryHint[],
): DatabaseRow {
  return entry.kind === "tenant-scope"
    ? tenantScopeRow(entry)
    : sqlRow(entry, hints);
}

function isListedKind(entry: DevtoolsEntry): boolean {
  return entry.kind === "query" || entry.kind === "tenant-scope";
}

function hasWellFormedSql(entry: DevtoolsEntry): boolean {
  return (
    entry.kind !== "query" ||
    typeof dataOf<QueryEntryData>(entry).sql === "string"
  );
}

export function databaseRows(entries: DevtoolsEntry[]): DatabaseRow[] {
  const listed = entries.filter(
    (entry) =>
      isListedKind(entry) && hasRecordData(entry) && hasWellFormedSql(entry),
  );
  const queries = listed.filter((entry) => entry.kind === "query");
  const hints = queryHints(
    queries.map((entry) => ({
      requestId: entry.requestId,
      sql: dataOf<QueryEntryData>(entry).sql,
      durationMs: dataOf<QueryEntryData>(entry).durationMs,
    })),
  );
  return newestFirst(listed.map((entry) => queryRow(entry, hints)));
}

export function refusalCount(entries: DevtoolsEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.kind === "tenant-scope" &&
      hasRecordData(entry) &&
      dataOf<TenantScopeEntryData>(entry).outcome === "refused",
  ).length;
}
