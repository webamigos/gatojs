import type { DevtoolsEntry, TruncatedData } from "@/shared/lib/devtools/kinds";

export interface CollectorLimits {
  maxEntriesPerSession: number;
  maxBytesPerSession: number;
  maxEntryBytes: number;
  maxSessions: number;
  unattributedMax: number;
  sessionTtlMs: number;
}

export const DEFAULT_COLLECTOR_LIMITS: CollectorLimits = {
  maxEntriesPerSession: 2000,
  maxBytesPerSession: 5_242_880,
  maxEntryBytes: 32_768,
  maxSessions: 8,
  unattributedMax: 500,
  sessionTtlMs: 1_800_000,
};

export type EntryInput = Omit<DevtoolsEntry, "seq" | "at">;

export interface EntriesQuery {
  since: number;
  limit: number;
  loopback: boolean;
}

export interface EntriesResult {
  epoch: string;
  entries: DevtoolsEntry[];
  lastSeq: number;
}

export interface Collector {
  epoch: string;
  openSession(): string;
  renewSession(id: string): boolean;
  hasSession(id: string): boolean;
  reserve(): number;
  release(seq: number): void;
  insert(seq: number, input: EntryInput): void;
  settled(): Promise<void>;
  track(pending: Promise<void>): void;
  entriesFor(sessionId: string, query: EntriesQuery): EntriesResult;
  clear(sessionId: string, loopback: boolean): void;
  bindRequest(requestId: string | null, sessionId: string | null): void;
  sessionOfRequest(requestId: string | null): string | null;
  sweep(): void;
  subscribe(listener: (entry: DevtoolsEntry) => void): () => void;
  sessionCount(): number;
}

interface StoredEntry {
  entry: DevtoolsEntry;
  bytes: number;
}

interface SessionState {
  lastSeenMs: number;
  stored: StoredEntry[];
  bytes: number;
}

const encoder = new TextEncoder();
const PREVIEW_CHARS = 200;

function byteLength(value: unknown): number {
  return encoder.encode(String(JSON.stringify(value))).length;
}

function limitedData(data: unknown, maxBytes: number): unknown {
  const serialized = String(JSON.stringify(data));
  const bytes = encoder.encode(serialized).length;
  if (bytes <= maxBytes) {
    return data;
  }
  return {
    truncated: true,
    bytes,
    preview: serialized.slice(0, PREVIEW_CHARS),
  } satisfies TruncatedData;
}

export function createCollector(options: {
  now: () => Date;
  random: () => string;
  limits?: Partial<CollectorLimits>;
}): Collector {
  const limits: CollectorLimits = {
    ...DEFAULT_COLLECTOR_LIMITS,
    ...options.limits,
  };
  const epoch = options.random();
  const sessions = new Map<string, SessionState>();
  const unattributed = Array.of<DevtoolsEntry>();
  const requestSessions = new Map<string | null, string>();
  const listeners = new Set<(entry: DevtoolsEntry) => void>();
  const pending = new Set<Promise<void>>();
  let lastReserved = 0;
  const reserved = new Set<number>();

  function nowMs(): number {
    return options.now().getTime();
  }

  function readableUpTo(): number {
    return Math.min(lastReserved, ...[...reserved].map((seq) => seq - 1));
  }

  function removeSession(id: string): void {
    sessions.delete(id);
    for (const [requestId, sessionId] of requestSessions) {
      if (sessionId === id) {
        requestSessions.delete(requestId);
      }
    }
  }

  function storeInSession(state: SessionState, entry: DevtoolsEntry): void {
    state.stored.push({ entry, bytes: byteLength(entry) });
    state.bytes += state.stored[state.stored.length - 1].bytes;
    while (
      state.stored.length > limits.maxEntriesPerSession ||
      state.bytes > limits.maxBytesPerSession
    ) {
      state.bytes -= (state.stored.shift() as StoredEntry).bytes;
    }
  }

  function storeUnattributed(entry: DevtoolsEntry): void {
    unattributed.push(entry);
    if (unattributed.length > limits.unattributedMax) {
      unattributed.shift();
    }
  }

  return {
    epoch,

    openSession() {
      if (sessions.size >= limits.maxSessions) {
        const oldest = sessions.keys().next().value as string;
        removeSession(oldest);
      }
      const id = options.random();
      sessions.set(id, { lastSeenMs: nowMs(), stored: [], bytes: 0 });
      return id;
    },

    renewSession(id) {
      const state = sessions.get(id);
      if (!state) {
        return false;
      }
      state.lastSeenMs = nowMs();
      sessions.delete(id);
      sessions.set(id, state);
      return true;
    },

    hasSession(id) {
      return sessions.has(id);
    },

    reserve() {
      lastReserved += 1;
      reserved.add(lastReserved);
      return lastReserved;
    },

    release(seq) {
      reserved.delete(seq);
    },

    insert(seq, input) {
      reserved.delete(seq);
      const data = limitedData(input.data, limits.maxEntryBytes);
      const entry: DevtoolsEntry = {
        ...input,
        seq,
        at: options.now().toISOString(),
        data,
      };
      if (input.session === null) {
        storeUnattributed(entry);
      } else {
        const state = sessions.get(input.session);
        if (!state) {
          return;
        }
        storeInSession(state, entry);
      }
      for (const listener of listeners) {
        listener(entry);
      }
    },

    track(promise) {
      const tracked = promise.then(
        () => undefined,
        () => undefined,
      );
      pending.add(tracked);
      void tracked.then(() => pending.delete(tracked));
    },

    async settled() {
      while (pending.size > 0) {
        await Promise.all(pending);
      }
    },

    entriesFor(sessionId, query) {
      const state = sessions.get(sessionId);
      if (!state) {
        return { epoch, entries: [], lastSeq: query.since };
      }
      const visible = state.stored.map((item) => item.entry);
      const candidates = query.loopback
        ? [...visible, ...unattributed]
        : visible;
      const readable = readableUpTo();
      const entries = candidates
        .filter((entry) => entry.seq > query.since && entry.seq <= readable)
        .sort((left, right) => left.seq - right.seq)
        .slice(0, query.limit);
      const last = entries[entries.length - 1];
      return { epoch, entries, lastSeq: last ? last.seq : query.since };
    },

    clear(sessionId, loopback) {
      const state = sessions.get(sessionId);
      if (!state) {
        return;
      }
      state.stored = [];
      state.bytes = 0;
      if (loopback) {
        unattributed.length = 0;
      }
    },

    bindRequest(requestId, sessionId) {
      // WHY: a null session becomes "null", which no random hex session id equals.
      if (requestId !== null && sessions.has(String(sessionId))) {
        requestSessions.set(requestId, String(sessionId));
      }
    },

    sessionOfRequest(requestId) {
      return requestSessions.get(requestId) ?? null;
    },

    sweep() {
      const current = nowMs();
      for (const [id, state] of [...sessions]) {
        if (current - state.lastSeenMs > limits.sessionTtlMs) {
          removeSession(id);
        }
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    sessionCount() {
      return sessions.size;
    },
  };
}
