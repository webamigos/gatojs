import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { queryHints } from "./query-hints";

export interface EntryStoreSnapshot {
  epoch: string | null;
  entries: DevtoolsEntry[];
  lastSeq: number;
  counts: Record<string, number>;
}

export interface AppendOptions {
  notify?: "now" | "microtask";
}

export interface EntryStore {
  append(entries: DevtoolsEntry[], options?: AppendOptions): void;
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

function isBrowserRecord(entry: DevtoolsEntry): boolean {
  return entry.seq < 0;
}

function byTimeThenSeq(a: DevtoolsEntry, b: DevtoolsEntry): number {
  return Number(a.at > b.at) - Number(a.at < b.at) || a.seq - b.seq;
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
  const serverSeqs = new Set<number>();
  const listeners = new Set<() => void>();
  const appendListeners = new Set<(entries: DevtoolsEntry[]) => void>();

  let pendingFresh: DevtoolsEntry[] = [];
  let flushScheduled = false;

  const notifyListeners = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const changed = (): void => {
    cached = null;
    notifyListeners();
  };

  const notifyAppended = (fresh: DevtoolsEntry[]): void => {
    for (const listener of [...appendListeners]) {
      listener(fresh);
    }
  };

  const flushPending = (): void => {
    flushScheduled = false;
    const batch = pendingFresh;
    pendingFresh = [];
    notifyListeners();
    notifyAppended(batch);
  };

  const notifyInMicrotask = (fresh: DevtoolsEntry[]): void => {
    cached = null;
    pendingFresh.push(...fresh);
    if (!flushScheduled) {
      flushScheduled = true;
      queueMicrotask(flushPending);
    }
  };

  return {
    append(incoming, appendOptions) {
      const fresh: DevtoolsEntry[] = [];
      for (const entry of incoming) {
        if (isBrowserRecord(entry) || !serverSeqs.has(entry.seq)) {
          serverSeqs.add(entry.seq);
          fresh.push(entry);
        }
      }
      if (fresh.length === 0) {
        return;
      }
      const merged = [...entries, ...fresh].sort(byTimeThenSeq);
      entries = merged.slice(Math.max(0, merged.length - options.maxEntries));
      for (const entry of fresh) {
        lastSeq = Math.max(lastSeq, entry.seq);
      }
      if (appendOptions?.notify === "microtask") {
        notifyInMicrotask(fresh);
        return;
      }
      changed();
      notifyAppended(fresh);
    },
    reset(nextEpoch) {
      epoch = nextEpoch;
      entries = entries.filter(isBrowserRecord);
      serverSeqs.clear();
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
    return JSON.stringify(entry).toLowerCase().includes(text);
  });
}

function isFailedSubscriber(subscriber: unknown): boolean {
  return (subscriber as { outcome?: unknown } | null)?.outcome === "error";
}

function isFailure(entry: DevtoolsEntry): boolean {
  const data = entry.data as Record<string, unknown> | null;
  switch (entry.kind) {
    case "command":
      return data?.success === false;
    case "event":
      return (
        Boolean(data?.rejected) ||
        (Array.isArray(data?.subscribers) &&
          data.subscribers.some(isFailedSubscriber))
      );
    case "tenant-scope":
      return data?.outcome === "refused";
    case "log":
      return data?.level === "error";
  }
  return false;
}

function toQueryEntry(entry: DevtoolsEntry) {
  const data = entry.data as Record<string, unknown> | null;
  return {
    requestId: entry.requestId,
    sql: String(data?.sql),
    durationMs:
      typeof data?.durationMs === "number"
        ? data.durationMs
        : (entry.durationMs ?? 0),
  };
}

export function unseenSeverity(
  entries: DevtoolsEntry[],
  lastSeenAt: string | null,
): Severity | null {
  const unseen = entries.filter(
    (entry) => lastSeenAt === null || entry.at > lastSeenAt,
  );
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
