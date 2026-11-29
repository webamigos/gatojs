import { logger } from "@/shared/lib/logger";
import { OUTBOX_CHANNEL } from "./channel";

export const OUTBOX_POLL_INTERVAL_MS = 5000;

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

export async function listenForOutbox(options: {
  client: ListenClient;
  onWake: () => void;
  pollIntervalMs?: number;
}): Promise<{ close(): Promise<void> }> {
  const { client, onWake } = options;
  client.on("notification", (message) => {
    if (message.channel === OUTBOX_CHANNEL) {
      onWake();
    }
  });
  client.on("error", (error) => {
    logger.error("outbox listen connection error", { error: error.message });
  });
  await client.connect();
  await client.query(`LISTEN ${OUTBOX_CHANNEL}`);
  const timer = setInterval(
    onWake,
    options.pollIntervalMs ?? OUTBOX_POLL_INTERVAL_MS,
  );
  return {
    async close() {
      clearInterval(timer);
      await client.end();
    },
  };
}
