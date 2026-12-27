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
    return JSON.parse(data as string) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

function isEntry(
  value: Record<string, unknown> | null,
): value is Record<string, unknown> & DevtoolsEntry {
  return value !== null && typeof value.seq === "number";
}

let sessionRequestInFlight: Promise<Response> | null = null;

function requestSessionOnce(deps: StreamDeps): Promise<Response> {
  // WHY: overlapping cookie-less session requests each open a session and the last Set-Cookie wins, detaching the stream.
  if (sessionRequestInFlight === null) {
    const request = deps.fetch(`${BASE}/session`, { method: "POST" });
    sessionRequestInFlight = request;
    const release = (): void => {
      sessionRequestInFlight = null;
    };
    request.then(release, release);
  }
  return sessionRequestInFlight;
}

export function connectDevtoolsStream(deps: StreamDeps): { close(): void } {
  const { store, onStatus } = deps;
  let closed = false;
  let source: StreamSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  let live = false;

  const reportWhileFallingBack = (status: StreamStatus): void => {
    if (!live) {
      onStatus(status);
    }
  };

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
      const response = await requestSessionOnce(deps);
      return response.ok;
    } catch {
      reportWhileFallingBack("unreachable");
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
        `${BASE}/entries?since=${store.lastSeq()}`,
      );
      if (closed) {
        return;
      }
      if (response.status === 401) {
        await postSession();
        return;
      }
      if (!response.ok) {
        reportWhileFallingBack("unreachable");
        return;
      }
      const body = (await response.json()) as {
        epoch?: unknown;
        entries?: unknown;
      };
      if (closed) {
        return;
      }
      reportWhileFallingBack("polling");
      if (!syncEpoch(body.epoch) && Array.isArray(body.entries)) {
        store.append(body.entries as DevtoolsEntry[]);
      }
    } catch {
      reportWhileFallingBack("unreachable");
    } finally {
      polling = false;
    }
  };

  const stopFallback = (): void => {
    clearInterval(pollTimer);
    pollTimer = undefined;
    clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  const closeSource = (): void => {
    source?.close();
    source = null;
  };

  const fallBack = (): void => {
    closeSource();
    live = false;
    onStatus("polling");
    pollTimer ??= setInterval(() => {
      void poll();
    }, POLL_MS);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      openStream();
    }, RETRY_MS);
  };

  function openStream(): void {
    const next = new deps.EventSource(
      `${BASE}/stream?since=${store.lastSeq()}`,
    );
    source = next;
    next.addEventListener("open", () => {
      stopFallback();
      live = true;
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
        store.append([entry], { notify: "frame" });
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
