import { Redis, type RedisOptions } from "ioredis";
import type { JobsEnv } from "../env";

export interface RedisConnection {
  url: string;
  options: RedisOptions;
}

type ConnectionEnv = Pick<JobsEnv, "REDIS_URL" | "REDIS_PASSWORD">;

const PRODUCER_MAX_RETRIES_PER_REQUEST = 3;
const PRODUCER_COMMAND_TIMEOUT_MS = 5000;
const DEFAULT_ERROR_LOG_INTERVAL_MS = 60_000;

function urlHasPassword(url: string): boolean {
  return new URL(url).password !== "";
}

function passwordOption(env: ConnectionEnv): Pick<RedisOptions, "password"> {
  if (env.REDIS_PASSWORD === undefined || urlHasPassword(env.REDIS_URL)) {
    return {};
  }
  return { password: env.REDIS_PASSWORD };
}

export function producerConnection(env: ConnectionEnv): RedisConnection {
  return {
    url: env.REDIS_URL,
    options: {
      lazyConnect: true,
      maxRetriesPerRequest: PRODUCER_MAX_RETRIES_PER_REQUEST,
      commandTimeout: PRODUCER_COMMAND_TIMEOUT_MS,
      ...passwordOption(env),
    },
  };
}

export function consumerConnection(env: ConnectionEnv): RedisConnection {
  return {
    url: env.REDIS_URL,
    options: {
      lazyConnect: true,
      maxRetriesPerRequest: null,
      ...passwordOption(env),
    },
  };
}

export function redisClient(connection: RedisConnection): Redis {
  return new Redis(connection.url, connection.options);
}

export function throttledErrorLogger(
  log: (message: string, attributes: Record<string, unknown>) => void,
  options: { intervalMs?: number; now?: () => number } = {},
): (error: Error) => void {
  const intervalMs = options.intervalMs ?? DEFAULT_ERROR_LOG_INTERVAL_MS;
  const now = options.now ?? Date.now;
  let lastLoggedAt: number | undefined;
  let suppressed = 0;
  return (error) => {
    const current = now();
    if (lastLoggedAt !== undefined && current - lastLoggedAt < intervalMs) {
      suppressed += 1;
      return;
    }
    log("redis connection error", {
      error: error.message,
      ...(suppressed > 0 ? { suppressed } : {}),
    });
    lastLoggedAt = current;
    suppressed = 0;
  };
}
