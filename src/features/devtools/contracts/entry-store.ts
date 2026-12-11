import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { queryHints } from "./query-hints";

export interface EntryStoreSnapshot {
  epoch: string | null;
  entries: DevtoolsEntry[];
  lastSeq: number;
  counts: Record<string, number>;
}

export interface EntryStore {
  append(entries: DevtoolsEntry[]): void;
  reset(epoch: string): void;
  adoptEpoch(epoch: string): void;
  clear(): void;
  onAppend(listener: (entries: DevtoolsEntry[]) => void): () => void;
  snapshot(): EntryStoreSnapshot;
  subscribe(listener: () => void): () => void;
}

export interface EntryFilter {
  kind?: string;
  text: string;
  page: string | null;
}

export type Severity = "error" | "hint";

export interface RequestGroup {
  requestId: string | null;
  entries: DevtoolsEntry[];
}

function countKinds(entries: DevtoolsEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    counts[entry.kind] = (counts[entry.kind] ?? 0) + 1;
  }
  return counts;
}

export function createEntryStore(options: { maxEntries: number }): EntryStore {
  let epoch: string | null = null;
  let entries: DevtoolsEntry[] = [];
  let lastSeq = 0;
  let cached: EntryStoreSnapshot | null = null;
  const listeners = new Set<() => void>();
  const appendListeners = new Set<(entries: DevtoolsEntry[]) => void>();

  const changed = (): void => {
    cached = null;
    for (const listener of [...listeners]) {
      listener();
    }
  };

  return {
    append(incoming) {
      const merged = [...entries, ...incoming].sort((a, b) => a.seq - b.seq);
      entries = merged.slice(Math.max(0, merged.length - options.maxEntries));
      for (const entry of incoming) {
        lastSeq = Math.max(lastSeq, entry.seq);
      }
      changed();
      for (const listener of [...appendListeners]) {
        listener(incoming);
      }
    },
    reset(nextEpoch) {
      epoch = nextEpoch;
      entries = [];
      lastSeq = 0;
      changed();
    },
    adoptEpoch(nextEpoch) {
      epoch = nextEpoch;
      changed();
    },
    clear() {
      entries = [];
      changed();
    },
    onAppend(listener) {
      appendListeners.add(listener);
      return () => {
        appendListeners.delete(listener);
      };
    },
    snapshot() {
      cached ??= { epoch, entries, lastSeq, counts: countKinds(entries) };
      return cached;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const LOCALE_PREFIX = /^\/[a-z]{2}(?=\/|$)/;

function withoutLocale(path: string): string {
  return path.replace(LOCALE_PREFIX, "") || "/";
}

export function filterEntries(
  entries: DevtoolsEntry[],
  filter: EntryFilter,
): DevtoolsEntry[] {
  const text = filter.text.toLowerCase();
  const page = filter.page === null ? null : withoutLocale(filter.page);
  return entries.filter((entry) => {
    if (filter.kind !== undefined && entry.kind !== filter.kind) {
      return false;
    }
    if (page !== null) {
      if (entry.page === null || withoutLocale(entry.page) !== page) {
        return false;
      }
    }
    return text === "" || JSON.stringify(entry).toLowerCase().includes(text);
  });
}

function fieldsOf(entry: DevtoolsEntry): Record<string, unknown> {
  return typeof entry.data === "object" && entry.data !== null
    ? (entry.data as Record<string, unknown>)
    : {};
}

function isFailure(entry: DevtoolsEntry): boolean {
  const data = fieldsOf(entry);
  switch (entry.kind) {
    case "command":
      return data.success === false;
    case "event": {
      const subscribers = Array.isArray(data.subscribers)
        ? (data.subscribers as { outcome?: unknown }[])
        : [];
      return (
        (data.rejected !== null && data.rejected !== undefined) ||
        subscribers.some((subscriber) => subscriber.outcome === "error")
      );
    }
    case "tenant-scope":
      return data.outcome === "refused";
    case "log":
      return data.level === "error";
    default:
      return false;
  }
}

function toQueryEntry(entry: DevtoolsEntry) {
  const data = fieldsOf(entry);
  return {
    requestId: entry.requestId,
    sql: typeof data.sql === "string" ? data.sql : "",
    durationMs:
      typeof data.durationMs === "number"
        ? data.durationMs
        : (entry.durationMs ?? 0),
  };
}

export function unseenSeverity(
  entries: DevtoolsEntry[],
  lastSeenSeq: number,
): Severity | null {
  const unseen = entries.filter((entry) => entry.seq > lastSeenSeq);
  if (unseen.some(isFailure)) {
    return "error";
  }
  const queries = unseen
    .filter((entry) => entry.kind === "query")
    .map(toQueryEntry);
  return queryHints(queries).length > 0 ? "hint" : null;
}

export function groupByRequest(entries: DevtoolsEntry[]): RequestGroup[] {
  const groups = new Map<string | null, RequestGroup>();
  for (const entry of entries) {
    const group = groups.get(entry.requestId);
    if (group) {
      group.entries.push(entry);
    } else {
      groups.set(entry.requestId, {
        requestId: entry.requestId,
        entries: [entry],
      });
    }
  }
  return [...groups.values()];
}
