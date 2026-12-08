import type { Redis } from "ioredis";

const COMMAND_TIMEOUT_MS = 2000;

let clientPromise: Promise<Redis> | null = null;

async function createClient(url: string): Promise<Redis> {
  const { Redis: RedisClient } = await import("ioredis");
  return new RedisClient(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    commandTimeout: COMMAND_TIMEOUT_MS,
  });
}

export function getRedisClient(): Promise<Redis | null> {
  const url = process.env.REDIS_URL;
  if (url === undefined || url === "") {
    return Promise.resolve(null);
  }
  clientPromise ??= createClient(url);
  return clientPromise;
}
