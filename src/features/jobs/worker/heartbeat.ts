import os from "node:os";
import type { Logger } from "@gatojs/observability";
import { logger } from "@/shared/lib/logger";

export const HEARTBEAT_INTERVAL_MS = 10_000;
export const HEARTBEAT_TTL_SECONDS = 30;

export interface HeartbeatClient {
  set(
    key: string,
    value: string,
    mode: "EX",
    seconds: number,
  ): Promise<unknown>;
  del(key: string): Promise<number>;
}

export interface HeartbeatIdentity {
  prefix: string;
  host: string;
  pid: number;
}

export interface HeartbeatOptions {
  client: HeartbeatClient;
  prefix: string;
  host?: string;
  pid?: number;
  log?: Logger;
}

export interface Heartbeat {
  stop(): Promise<void>;
}

export function heartbeatKey(identity: HeartbeatIdentity): string {
  return `${identity.prefix}:workers:${identity.host}-${identity.pid}`;
}

export async function startHeartbeat(
  options: HeartbeatOptions,
): Promise<Heartbeat> {
  const log = options.log ?? logger;
  const key = heartbeatKey({
    prefix: options.prefix,
    host: options.host ?? os.hostname(),
    pid: options.pid ?? process.pid,
  });
  const beat = () =>
    options.client.set(key, String(Date.now()), "EX", HEARTBEAT_TTL_SECONDS);

  await beat();
  const timer = setInterval(() => {
    beat().catch((error: unknown) => {
      log.warn("jobs worker heartbeat write failed", { err: error });
    });
  }, HEARTBEAT_INTERVAL_MS);

  return {
    async stop() {
      clearInterval(timer);
      await options.client.del(key);
    },
  };
}
