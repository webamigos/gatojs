import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  N_PLUS_ONE_THRESHOLD,
  SLOW_QUERY_MS,
  normalizeSqlShape,
} from "./query-hints";

const FRAME_FALLBACK_MS = 100;

export interface EntryStoreSnapshot {
  epoch: string | null;
  entries: DevtoolsEntry[];
  lastSeq: number;
  counts: Record<string, number>;
}

export interface AppendOptions {
  notify?: "now" | "microtask" | "frame";
}

export interface EntryStore {
  append(entries: DevtoolsEntry[], options?: AppendOptions): void;
  reset(epoch: string): void;
  adoptEpoch(epoch: string): void;
  clear(): void;
  onAppend(listener: (entries: DevtoolsEntry[]) => void): () => void;
  snapshot(): EntryStoreSnapshot;
  lastSeq(): number;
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

function mergeInOrder(
  stored: DevtoolsEntry[],
  added: DevtoolsEntry[],
): DevtoolsEntry[] {
  const ordered = [...added].sort(byTimeThenSeq);
  const newest = stored.at(-1);
  const merged = [...stored, ...ordered];
  return newest === undefined || byTimeThenSeq(newest, ordered[0]) <= 0
    ? merged
    : merged.sort(byTimeThenSeq);
}

function onNextFrame(run: () => void): () => void {
  // WHY: a hidden tab runs no animation frames.
  const timer = setTimeout(run, FRAME_FALLBACK_MS);
  const frame = globalThis.requestAnimationFrame?.(run);
  return () => {
    clearTimeout(timer);
    globalThis.cancelAnimationFrame?.(frame);
  };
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

  let waiting: DevtoolsEntry[] = [];
  let cancelFrame: (() => void) | null = null;

  const takeWaiting = (): DevtoolsEntry[] => {
    cancelFrame?.();
    cancelFrame = null;
    const taken = waiting;
    waiting = [];
    return taken;
  };

  const store = (added: DevtoolsEntry[]): void => {
    const merged = mergeInOrder(entries, added);
    entries = merged.slice(Math.max(0, merged.length - options.maxEntries));
  };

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

  const storeNow = (added: DevtoolsEntry[]): void => {
    store(added);
    changed();
    notifyAppended(added);
  };

  const waitForFrame = (fresh: DevtoolsEntry[]): void => {
    waiting.push(...fresh);
    cancelFrame ??= onNextFrame(() => storeNow(takeWaiting()));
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
      for (const entry of fresh) {
        lastSeq = Math.max(lastSeq, entry.seq);
      }
      if (appendOptions?.notify === "frame") {
        waitForFrame(fresh);
        return;
      }
      const added = [...takeWaiting(), ...fresh];
      if (appendOptions?.notify === "microtask") {
        store(added);
        notifyInMicrotask(added);
        return;
      }
      storeNow(added);
    },
    reset(nextEpoch) {
      takeWaiting();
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
      takeWaiting();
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
    lastSeq: () => lastSeq,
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

interface EntryFindings {
  failed: boolean;
  slow: boolean;
  repeatKey: string | null;
}

function findingsOf(entry: DevtoolsEntry): EntryFindings {
  const failed = isFailure(entry);
  if (entry.kind !== "query") {
    return { failed, slow: false, repeatKey: null };
  }
  const data = entry.data as Record<string, unknown> | null;
  const durationMs =
    typeof data?.durationMs === "number"
      ? data.durationMs
      : (entry.durationMs ?? 0);
  return {
    failed,
    slow: durationMs > SLOW_QUERY_MS,
    repeatKey:
      entry.requestId === null
        ? null
        : `${entry.requestId}\u0000${normalizeSqlShape(String(data?.sql))}`,
  };
}

export function trackUnseenSeverity(
  lastSeenAt: string | null,
): (entries: DevtoolsEntry[]) => Severity | null {
  const counted = new Map<DevtoolsEntry, EntryFindings>();
  const repeats = new Map<string, number>();
  let failed = 0;
  let slow = 0;
  let repeatedShapes = 0;

  const count = (findings: EntryFindings, step: 1 | -1): void => {
    failed += findings.failed ? step : 0;
    slow += findings.slow ? step : 0;
    if (findings.repeatKey === null) {
      return;
    }
    const before = repeats.get(findings.repeatKey) ?? 0;
    const after = before + step;
    if (after === 0) {
      repeats.delete(findings.repeatKey);
    } else {
      repeats.set(findings.repeatKey, after);
    }
    if (Math.max(before, after) === N_PLUS_ONE_THRESHOLD) {
      repeatedShapes += step;
    }
  };

  return (entries) => {
    const present = new Set(entries);
    for (const [entry, findings] of counted) {
      if (!present.has(entry)) {
        counted.delete(entry);
        count(findings, -1);
      }
    }
    for (const entry of entries) {
      const isUnseen = lastSeenAt === null || entry.at > lastSeenAt;
      if (isUnseen && !counted.has(entry)) {
        const findings = findingsOf(entry);
        counted.set(entry, findings);
        count(findings, 1);
      }
    }
    if (failed > 0) {
      return "error";
    }
    return slow > 0 || repeatedShapes > 0 ? "hint" : null;
  };
}

export function unseenSeverity(
  entries: DevtoolsEntry[],
  lastSeenAt: string | null,
): Severity | null {
  return trackUnseenSeverity(lastSeenAt)(entries);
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
