import type { Redis } from "ioredis";

export const WORKER_STALE_AFTER_MS = 60_000;

const SCAN_BATCH_SIZE = 100;
const EPOCH_MS_PATTERN = /^\d+$/;

export interface WorkerHeartbeat {
  id: string;
  lastBeatAt: number;
}

export function summarizeWorkers(
  beats: readonly WorkerHeartbeat[],
  now: number,
): { live: WorkerHeartbeat[]; noWorkerRunning: boolean } {
  const live = beats.filter(
    (beat) => now - beat.lastBeatAt <= WORKER_STALE_AFTER_MS,
  );
  return { live, noWorkerRunning: live.length === 0 };
}

async function heartbeatKeys(
  client: Redis,
  pattern: string,
): Promise<string[]> {
  const keys = new Set<string>();
  let cursor = "0";
  do {
    const [next, batch] = await client.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      SCAN_BATCH_SIZE,
    );
    batch.forEach((key) => keys.add(key));
    cursor = next;
  } while (cursor !== "0");
  return [...keys];
}

export async function readWorkerHeartbeats(
  client: Redis,
  prefix: string,
): Promise<WorkerHeartbeat[]> {
  const keyPrefix = `${prefix}:workers:`;
  const keys = await heartbeatKeys(client, `${keyPrefix}*`);
  const values = keys.length === 0 ? [] : await client.mget(...keys);
  return keys.flatMap((key, index) => {
    const value = values[index];
    if (
      value === null ||
      value === undefined ||
      !EPOCH_MS_PATTERN.test(value)
    ) {
      return [];
    }
    return [{ id: key.slice(keyPrefix.length), lastBeatAt: Number(value) }];
  });
}
