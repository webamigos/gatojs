import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { getCollector } from "./instance";

const HEARTBEAT_MS = 5000;
const BATCH_MS = 100;
const RETRY_MS = 1000;
const LAST_EVENT_ID = /^([^:]+):(\d+)$/;

export interface StreamRequest {
  sessionId: string;
  loopback: boolean;
  lastEventId: string | null;
  since: string | null;
  signal: AbortSignal;
}

interface Resume {
  reset: boolean;
  since: number;
}

function resumeFrom(
  lastEventId: string | null,
  since: string | null,
  epoch: string,
): Resume {
  if (lastEventId === null) {
    const fromQuery = Number(since ?? 0);
    return {
      reset: false,
      since: Number.isSafeInteger(fromQuery) ? Math.max(0, fromQuery) : 0,
    };
  }
  const match = LAST_EVENT_ID.exec(lastEventId);
  if (match === null || match[1] !== epoch) {
    return { reset: true, since: 0 };
  }
  return { reset: false, since: Number(match[2]) };
}

function event(name: string, data: unknown, id?: string): string {
  const idLine = id === undefined ? "" : `id: ${id}\n`;
  return `${idLine}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function createDevtoolsStream(request: StreamRequest): ReadableStream {
  const collector = getCollector();
  const encoder = new TextEncoder();
  let unsubscribe = (): void => undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let batch: ReturnType<typeof setInterval> | undefined;
  let open = true;

  function stop(): boolean {
    if (!open) {
      return false;
    }
    open = false;
    clearInterval(heartbeat);
    clearInterval(batch);
    unsubscribe();
    return true;
  }

  return new ReadableStream({
    start(controller) {
      const send = (text: string): void => {
        if (open) {
          controller.enqueue(encoder.encode(text));
        }
      };
      const sendEntry = (entry: DevtoolsEntry): void => {
        send(event("entry", entry, `${collector.epoch}:${entry.seq}`));
      };
      const finish = (): void => {
        if (stop()) {
          controller.close();
        }
      };
      if (request.signal.aborted) {
        finish();
        return;
      }
      request.signal.addEventListener("abort", finish);

      const resume = resumeFrom(
        request.lastEventId,
        request.since,
        collector.epoch,
      );
      const everything = collector.entriesFor(request.sessionId, {
        since: 0,
        limit: Number.MAX_SAFE_INTEGER,
        loopback: request.loopback,
      });
      send(`retry: ${RETRY_MS}\n\n`);
      send(
        event("hello", { epoch: collector.epoch, lastSeq: everything.lastSeq }),
      );
      if (resume.reset) {
        send(event("reset", { epoch: collector.epoch }));
      }

      let lastSent = resume.since;
      let changed = true;
      let flushing = false;
      const flush = async (): Promise<void> => {
        if (flushing || !changed) {
          return;
        }
        flushing = true;
        changed = false;
        await collector.settled();
        flushing = false;
        if (!open) {
          return;
        }
        const batchResult = collector.entriesFor(request.sessionId, {
          since: lastSent,
          limit: Number.MAX_SAFE_INTEGER,
          loopback: request.loopback,
        });
        const fresh = batchResult.entries
          .filter((entry) => entry.seq > lastSent)
          .sort((left, right) => left.seq - right.seq);
        fresh.forEach(sendEntry);
        lastSent = Math.max(lastSent, batchResult.lastSeq);
      };

      unsubscribe = collector.subscribe((entry) => {
        if (
          entry.session === request.sessionId ||
          (entry.session === null && request.loopback)
        ) {
          changed = true;
        }
      });
      batch = setInterval(() => {
        void flush();
      }, BATCH_MS);
      heartbeat = setInterval(() => {
        if (!collector.renewSession(request.sessionId)) {
          finish();
          return;
        }
        send(": heartbeat\n\n");
      }, HEARTBEAT_MS);
    },
    cancel() {
      stop();
    },
  });
}

export const STREAM_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
};
