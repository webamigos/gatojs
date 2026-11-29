import { logger } from "@/shared/lib/logger";
import { OUTBOX_CHANNEL } from "./channel";

export const OUTBOX_POLL_INTERVAL_MS = 5000;
export const LISTEN_RECONNECT_INITIAL_MS = 1000;
export const LISTEN_RECONNECT_MAX_MS = 30_000;

export interface ListenClient {
  connect(): Promise<unknown>;
  query(sql: string): Promise<unknown>;
  on(
    event: "notification",
    listener: (message: { channel: string }) => void,
  ): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  end(): Promise<void>;
}

interface ReconnectBackoff {
  initialMs: number;
  maxMs: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function coalesceWakes(run: () => Promise<unknown>): () => void {
  let running = false;
  let wokenDuringRun = false;

  async function runUntilSettled(): Promise<void> {
    running = true;
    do {
      wokenDuringRun = false;
      try {
        await run();
      } catch (error) {
        logger.error("outbox relay batch failed", { error });
      }
    } while (wokenDuringRun);
    running = false;
  }

  return () => {
    if (running) {
      wokenDuringRun = true;
      return;
    }
    void runUntilSettled();
  };
}

function endQuietly(client: ListenClient): void {
  client.end().catch((error: unknown) => {
    logger.error("outbox listen client end failed", {
      error: errorMessage(error),
    });
  });
}

export async function listenForOutbox(options: {
  createClient: () => ListenClient;
  onWake: () => Promise<unknown>;
  pollIntervalMs?: number;
  reconnect?: ReconnectBackoff;
}): Promise<{ close(): Promise<void> }> {
  const wake = coalesceWakes(options.onWake);
  const backoff = options.reconnect ?? {
    initialMs: LISTEN_RECONNECT_INITIAL_MS,
    maxMs: LISTEN_RECONNECT_MAX_MS,
  };
  let closed = false;
  let current: ListenClient | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let nextReconnectMs = backoff.initialMs;

  function scheduleReconnect(): void {
    if (closed) {
      return;
    }
    const delayMs = nextReconnectMs;
    nextReconnectMs = Math.min(delayMs * 2, backoff.maxMs);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      void reconnect();
    }, delayMs);
  }

  function handleError(client: ListenClient, error: Error): void {
    if (client !== current) {
      return;
    }
    logger.error("outbox listen connection error", { error: error.message });
    current = undefined;
    endQuietly(client);
    scheduleReconnect();
  }

  async function connectClient(): Promise<void> {
    const client = options.createClient();
    client.on("notification", (message) => {
      if (message.channel === OUTBOX_CHANNEL) {
        wake();
      }
    });
    client.on("error", (error) => handleError(client, error));
    try {
      await client.connect();
      await client.query(`LISTEN ${OUTBOX_CHANNEL}`);
    } catch (error) {
      endQuietly(client);
      throw error;
    }
    if (closed) {
      endQuietly(client);
      return;
    }
    current = client;
  }

  async function reconnect(): Promise<void> {
    try {
      await connectClient();
    } catch (error) {
      logger.error("outbox listen reconnect failed", {
        error: errorMessage(error),
      });
      scheduleReconnect();
      return;
    }
    nextReconnectMs = backoff.initialMs;
    if (!closed) {
      wake();
    }
  }

  await connectClient();
  const pollTimer = setInterval(
    wake,
    options.pollIntervalMs ?? OUTBOX_POLL_INTERVAL_MS,
  );
  return {
    async close() {
      closed = true;
      clearInterval(pollTimer);
      clearTimeout(reconnectTimer);
      const client = current;
      current = undefined;
      await client?.end();
    },
  };
}
