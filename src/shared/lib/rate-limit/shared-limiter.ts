import { createMemoryLimiter } from "./memory-limiter";
import { createRedisLimiter, type EvalClient } from "./redis-limiter";
import type { RateLimiter, RateLimitState } from "./types";

const CLIENT_READY_LIMIT_MS = 2_000;

type Options = {
  getClient: () => Promise<EvalClient | null>;
  prefix: string;
  onError: (error: unknown) => void;
  waitMs?: number;
  pauseMs?: number;
  now?: () => number;
};

type LimiterCall = (limiter: RateLimiter) => Promise<RateLimitState>;

async function within<T>(
  work: Promise<T>,
  limitMs: number,
  lateMessage: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(lateMessage)), limitMs);
    timer.unref();
  });
  try {
    // WHY: the race also handles the promise that settles second, so a late rejection of
    // Redis is never unhandled.
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createSharedLimiter({
  getClient,
  prefix,
  onError,
  waitMs,
  // WHY: with 0, a given clock set back after a failure would still pause Redis.
  pauseMs = Number.NEGATIVE_INFINITY,
  now = () => performance.now(),
}: Options): RateLimiter {
  const memory = createMemoryLimiter({ now });
  let pausedUntil = Number.NEGATIVE_INFINITY;

  // WHY: loading the Redis client after a start can take longer than waitMs, which is only for
  // the answer of Redis.
  function readyClient(): Promise<EvalClient | null> {
    return waitMs === undefined
      ? getClient()
      : within(
          getClient(),
          CLIENT_READY_LIMIT_MS,
          `The Redis client was not ready in ${CLIENT_READY_LIMIT_MS} ms`,
        );
  }

  async function askRedis(call: LimiterCall): Promise<RateLimitState | null> {
    const client = await readyClient();
    if (client === null) {
      return null;
    }
    const answer = call(createRedisLimiter({ client, prefix }));
    return waitMs === undefined
      ? answer
      : within(answer, waitMs, `Redis did not answer in ${waitMs} ms`);
  }

  async function run(call: LimiterCall): Promise<RateLimitState> {
    if (now() < pausedUntil) {
      return call(memory);
    }
    try {
      const state = await askRedis(call);
      return state ?? call(memory);
    } catch (error) {
      pausedUntil = now() + pauseMs;
      onError(error);
      return call(memory);
    }
  }

  return {
    consume: (key, rule) => run((limiter) => limiter.consume(key, rule)),
    peek: (key, rule) => run((limiter) => limiter.peek(key, rule)),
  };
}
