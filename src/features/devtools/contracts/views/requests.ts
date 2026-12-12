import {
  isTruncatedData,
  type DevtoolsEntry,
  type RequestEntryData,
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
  truncated?: true;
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

function firstCommandKeys(entries: DevtoolsEntry[]): Map<string, string> {
  const firstBySeq = new Map<string, DevtoolsEntry>();
  for (const entry of entries) {
    if (
      entry.kind !== "command" ||
      entry.requestId === null ||
      !hasRecordData(entry) ||
      isTruncatedData(entry.data)
    ) {
      continue;
    }
    const first = firstBySeq.get(entry.requestId);
    if (first === undefined || entry.seq < first.seq) {
      firstBySeq.set(entry.requestId, entry);
    }
  }
  return new Map(
    [...firstBySeq].map(([requestId, entry]) => [
      requestId,
      dataOf<{ key: string }>(entry).key,
    ]),
  );
}

function titleOf(
  entry: DevtoolsEntry,
  commandKeys: Map<string, string>,
): string {
  const data = dataOf<RequestEntryData>(entry);
  const base = `${data.method} ${data.path}`;
  if (data.type !== "action" || entry.requestId === null) {
    return base;
  }
  const key = commandKeys.get(entry.requestId);
  return key === undefined ? base : `${base} · ${key}`;
}

export function requestRow(
  entry: DevtoolsEntry,
  commandKeys: Map<string, string> = new Map(),
): RequestRow {
  if (isTruncatedData(entry.data)) {
    return {
      seq: entry.seq,
      requestId: entry.requestId,
      title: entry.data.preview,
      status: null,
      duration: formatDuration(entry.durationMs),
      detail: null,
      truncated: true,
    };
  }
  const data = dataOf<RequestEntryData>(entry);
  return {
    seq: entry.seq,
    requestId: entry.requestId,
    title: titleOf(entry, commandKeys),
    status: data.status === null ? null : String(data.status),
    duration: formatDuration(entry.durationMs),
    detail: requestDetail(data),
  };
}

export function requestRows(entries: DevtoolsEntry[]): RequestRow[] {
  const commandKeys = firstCommandKeys(entries);
  return newestFirst(
    entries
      .filter((entry) => entry.kind === "request" && hasRecordData(entry))
      .map((entry) => requestRow(entry, commandKeys)),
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
  if (isTruncatedData(entry.data)) {
    return entry.data.preview;
  }
  const data = dataOf<Record<string, unknown>>(entry);
  switch (entry.kind) {
    case "context":
      return String(data.outcome ?? data.organizationId ?? entry.kind);
    case "slot":
      return String(data.slot);
    case "override":
      return String(data.handle);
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
