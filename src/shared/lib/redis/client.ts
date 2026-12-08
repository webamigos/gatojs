import type { Redis } from "ioredis";

const COMMAND_TIMEOUT_MS = 2000;

let clientPromise: Promise<Redis> | null = null;

function passwordOption(url: string): { password?: string } {
  const password = process.env.REDIS_PASSWORD;
  if (
    password === undefined ||
    password.trim() === "" ||
    new URL(url).password !== ""
  ) {
    return {};
  }
  return { password };
}

async function createClient(url: string): Promise<Redis> {
  const { Redis: RedisClient } = await import("ioredis");
  return new RedisClient(url, {
    ...passwordOption(url),
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    commandTimeout: COMMAND_TIMEOUT_MS,
  });
}

function configuredUrl(): string | null {
  const url = process.env.REDIS_URL?.trim();
  return url === undefined || url === "" ? null : url;
}

export function isRedisConfigured(): boolean {
  return configuredUrl() !== null;
}

export function getRedisClient(): Promise<Redis | null> {
  const url = configuredUrl();
  if (url === null) {
    return Promise.resolve(null);
  }
  clientPromise ??= createClient(url);
  return clientPromise;
}
