import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import type { EntryStore } from "../contracts/entry-store";

const BASE = "/api/gato/devtools";
const POLL_MS = 2000;
const RETRY_MS = 10000;

export type StreamStatus = "connecting" | "live" | "polling" | "unreachable";

export interface StreamMessage {
  data?: string;
}

export interface StreamSource {
  addEventListener(
    type: string,
    listener: (event: StreamMessage) => void,
  ): void;
  close(): void;
}

export interface StreamDeps {
  fetch: (url: string, init?: { method?: string }) => Promise<Response>;
  EventSource: new (url: string) => StreamSource;
  store: EntryStore;
  onStatus: (status: StreamStatus) => void;
}

function parseObject(data: string | undefined): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(data ?? "");
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isEntry(
  value: Record<string, unknown> | null,
): value is Record<string, unknown> & DevtoolsEntry {
  return value !== null && typeof value.seq === "number";
}

export function connectDevtoolsStream(deps: StreamDeps): { close(): void } {
  const { store, onStatus } = deps;
  let closed = false;
  let source: StreamSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let polling = false;

  const syncEpoch = (epoch: unknown): boolean => {
    if (typeof epoch !== "string") {
      return false;
    }
    const current = store.snapshot().epoch;
    if (current === null) {
      store.adoptEpoch(epoch);
      return false;
    }
    if (current !== epoch) {
      store.reset(epoch);
      return true;
    }
    return false;
  };

  const postSession = async (): Promise<boolean> => {
    try {
      const response = await deps.fetch(`${BASE}/session`, { method: "POST" });
      return response.ok;
    } catch {
      onStatus("unreachable");
      return false;
    }
  };

  const poll = async (): Promise<void> => {
    if (polling) {
      return;
    }
    polling = true;
    try {
      const response = await deps.fetch(
        `${BASE}/entries?since=${store.snapshot().lastSeq}`,
      );
      if (closed) {
        return;
      }
      if (response.status === 401) {
        await postSession();
        return;
      }
      if (!response.ok) {
        onStatus("unreachable");
        return;
      }
      const body = (await response.json()) as {
        epoch?: unknown;
        entries?: unknown;
      };
      if (closed) {
        return;
      }
      onStatus("polling");
      if (!syncEpoch(body.epoch) && Array.isArray(body.entries)) {
        store.append(body.entries as DevtoolsEntry[]);
      }
    } catch {
      onStatus("unreachable");
    } finally {
      polling = false;
    }
  };

  const stopFallback = (): void => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const closeSource = (): void => {
    source?.close();
    source = null;
  };

  const fallBack = (): void => {
    closeSource();
    onStatus("polling");
    pollTimer ??= setInterval(() => {
      void poll();
    }, POLL_MS);
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      openStream();
    }, RETRY_MS);
  };

  function openStream(): void {
    closeSource();
    const next = new deps.EventSource(
      `${BASE}/stream?since=${store.snapshot().lastSeq}`,
    );
    source = next;
    next.addEventListener("open", () => {
      stopFallback();
      onStatus("live");
    });
    next.addEventListener("hello", (event) => {
      syncEpoch(parseObject(event.data)?.epoch);
    });
    next.addEventListener("reset", (event) => {
      const epoch = parseObject(event.data)?.epoch;
      if (typeof epoch === "string") {
        store.reset(epoch);
      }
    });
    next.addEventListener("entry", (event) => {
      const entry = parseObject(event.data);
      if (isEntry(entry)) {
        store.append([entry]);
      }
    });
    next.addEventListener("error", fallBack);
  }

  const start = async (): Promise<void> => {
    onStatus("connecting");
    const posted = await postSession();
    if (closed) {
      return;
    }
    if (posted) {
      openStream();
    } else {
      fallBack();
    }
  };

  void start();

  return {
    close() {
      closed = true;
      stopFallback();
      closeSource();
    },
  };
}
