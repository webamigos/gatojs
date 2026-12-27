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

export type RequestTone =
  | "info"
  | "success"
  | "warning"
  | "destructive"
  | "secondary"
  | "violet"
  | "cyan"
  | "outline";

const METHOD_TONES: Record<string, RequestTone> = {
  GET: "info",
  POST: "success",
  PUT: "warning",
  PATCH: "warning",
  DELETE: "destructive",
};

const KIND_TONES: Record<string, RequestTone> = {
  query: "cyan",
  command: "violet",
  event: "info",
  permission: "success",
  "tenant-scope": "warning",
  log: "secondary",
};

export function methodTone(method: string): RequestTone {
  return Object.hasOwn(METHOD_TONES, method.toUpperCase())
    ? METHOD_TONES[method.toUpperCase()]
    : "secondary";
}

export function kindTone(kind: string): RequestTone {
  return Object.hasOwn(KIND_TONES, kind) ? KIND_TONES[kind] : "outline";
}

export function statusTone(status: string): RequestTone {
  switch (status[0]) {
    case "5":
      return "destructive";
    case "4":
      return "warning";
    case "3":
      return "secondary";
    default:
      return "info";
  }
}

export interface RequestRow {
  seq: number;
  requestId: string | null;
  method: string;
  path: string;
  commandKey: string | null;
  title: string;
  status: string | null;
  duration: string | null;
  detail: RequestDetail | null;
  truncated?: true;
  toolName?: string;
}

export interface RequestChildRow {
  seq: number;
  kind: string;
  label: string;
}

const TOOL_CALL_KIND = "mcp.tool-call";

function requestDetail(data: RequestEntryData): RequestDetail | null {
  if (data.actionId !== null) {
    return { kind: "action", id: data.actionId };
  }
  return data.route === null ? null : { kind: "route", route: data.route };
}

function firstNamesByRequest(
  entries: DevtoolsEntry[],
  kind: string,
  field: string,
): Map<string, string> {
  const firstBySeq = new Map<string, DevtoolsEntry>();
  for (const entry of entries) {
    if (
      entry.kind !== kind ||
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
      dataOf<Record<string, string>>(entry)[field],
    ]),
  );
}

function commandKeyOf(
  entry: DevtoolsEntry,
  commandKeys: Map<string, string>,
): string | null {
  const data = dataOf<RequestEntryData>(entry);
  if (data.type !== "action" || entry.requestId === null) {
    return null;
  }
  return commandKeys.get(entry.requestId) ?? null;
}

function titleOf(data: RequestEntryData, name: string | null): string {
  const base = `${data.method} ${data.path}`;
  return name === null ? base : `${base} · ${name}`;
}

export function requestRow(
  entry: DevtoolsEntry,
  commandKeys: Map<string, string> = new Map(),
  toolNames: Map<string, string> = new Map(),
): RequestRow {
  if (isTruncatedData(entry.data)) {
    return {
      seq: entry.seq,
      requestId: entry.requestId,
      method: "",
      path: "",
      commandKey: null,
      title: entry.data.preview,
      status: null,
      duration: formatDuration(entry.durationMs),
      detail: null,
      truncated: true,
    };
  }
  const data = dataOf<RequestEntryData>(entry);
  const commandKey = commandKeyOf(entry, commandKeys);
  const toolName = toolNames.get(String(entry.requestId));
  return {
    seq: entry.seq,
    requestId: entry.requestId,
    method: data.method,
    path: data.path,
    commandKey,
    title: titleOf(data, toolName ?? commandKey),
    status: data.status === null ? null : String(data.status),
    duration: formatDuration(entry.durationMs),
    detail: requestDetail(data),
    toolName,
  };
}

export function requestRows(entries: DevtoolsEntry[]): RequestRow[] {
  const commandKeys = firstNamesByRequest(entries, "command", "key");
  const toolNames = firstNamesByRequest(entries, TOOL_CALL_KIND, "tool");
  return newestFirst(
    entries
      .filter((entry) => entry.kind === "request" && hasRecordData(entry))
      .map((entry) => requestRow(entry, commandKeys, toolNames)),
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
    case "devtools.mail":
      return String(data.subject);
    case "jobs.enqueue":
      return String(data.job);
    case "devtools.service-call":
      return `${String(data.service)} · ${String(data.method)} ${String(data.path)}`;
    case TOOL_CALL_KIND:
      return String(data.tool);
    default:
      return entry.kind;
  }
}

export function requestChildRow(entry: DevtoolsEntry): RequestChildRow {
  return { seq: entry.seq, kind: entry.kind, label: childLabel(entry) };
}
