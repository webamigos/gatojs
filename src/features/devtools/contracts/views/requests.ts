import type {
  DevtoolsEntry,
  RequestEntryData,
} from "@/shared/lib/devtools/kinds";
import {
  dataOf,
  formatDuration,
  hasRecordData,
  newestFirst,
} from "./entry-data";

export type RequestDetail =
  { kind: "route"; route: string } | { kind: "action"; id: string };

export interface RequestRow {
  seq: number;
  requestId: string | null;
  title: string;
  status: string | null;
  duration: string | null;
  detail: RequestDetail | null;
}

export interface RequestChildRow {
  seq: number;
  kind: string;
  label: string;
}

function requestDetail(data: RequestEntryData): RequestDetail | null {
  if (data.actionId !== null) {
    return { kind: "action", id: data.actionId };
  }
  return data.route === null ? null : { kind: "route", route: data.route };
}

export function requestRow(entry: DevtoolsEntry): RequestRow {
  const data = dataOf<RequestEntryData>(entry);
  return {
    seq: entry.seq,
    requestId: entry.requestId,
    title: `${data.method} ${data.path}`,
    status: data.status === null ? null : String(data.status),
    duration: formatDuration(entry.durationMs),
    detail: requestDetail(data),
  };
}

export function requestRows(entries: DevtoolsEntry[]): RequestRow[] {
  return newestFirst(
    entries
      .filter((entry) => entry.kind === "request" && hasRecordData(entry))
      .map(requestRow),
  );
}

export function requestChildren(
  entries: DevtoolsEntry[],
  requestId: string,
): DevtoolsEntry[] {
  return entries
    .filter(
      (entry) => entry.requestId === requestId && entry.kind !== "request",
    )
    .sort((a, b) => a.seq - b.seq);
}

function childLabel(entry: DevtoolsEntry): string {
  if (!hasRecordData(entry)) {
    return entry.kind;
  }
  const data = dataOf<Record<string, unknown>>(entry);
  switch (entry.kind) {
    case "command":
    case "permission":
      return String(data.key);
    case "event":
      return String(data.name);
    case "query":
      return String(data.sql);
    case "log":
      return String(data.message);
    case "tenant-scope":
      return `${String(data.model)}.${String(data.operation)}`;
    default:
      return entry.kind;
  }
}

export function requestChildRow(entry: DevtoolsEntry): RequestChildRow {
  return { seq: entry.seq, kind: entry.kind, label: childLabel(entry) };
}
